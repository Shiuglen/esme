import { describe, expect, it } from 'vitest'
import {
  aCaptura, accionAPantalla, aPantalla, desdeAnthropic, desdeOpenAI, haciaAnthropic, haciaOpenAI, keysymDe, keysymDeCaracter,
  leerAccionCualquiera, leerTeclas, lineaDe, tamanoParaModelo, validarAccion,
} from './acciones'
import type { AccionEscritorio } from './tipos'

const PANTALLA = { ancho: 1280, alto: 800 }

describe('validar: cada op pide lo suyo', () => {
  it('acepta las nueve acciones bien formadas', () => {
    const buenas: AccionEscritorio[] = [
      { op: 'captura' }, { op: 'mover', x: 1, y: 2 }, { op: 'clic', x: 3, y: 4 }, { op: 'clic', ref: 'e3' },
      { op: 'arrastrar', x: 5, y: 6, desde: { x: 1, y: 1 } }, { op: 'escribir', texto: 'hola' }, { op: 'tecla', teclas: 'ctrl+s' },
      { op: 'desplazar', hacia: 'abajo' }, { op: 'esperar', ms: 10 }, { op: 'abrir', programa: 'xterm' },
    ]
    for (const a of buenas) expect(validarAccion(a), JSON.stringify(a)).toMatchObject({ ok: true })
  })
  it('rechaza lo que falta o sobra', () => {
    expect(validarAccion({ op: 'clic' })).toMatchObject({ ok: false })
    expect(validarAccion({ op: 'clic', x: 1, y: 1, veces: 4 })).toMatchObject({ ok: false })
    expect(validarAccion({ op: 'mover', x: 1 })).toMatchObject({ ok: false })
    expect(validarAccion({ op: 'escribir', texto: '' })).toMatchObject({ ok: false })
    expect(validarAccion({ op: 'tecla', teclas: 'hiper+q' })).toMatchObject({ ok: false })
    expect(validarAccion({ op: 'desplazar' })).toMatchObject({ ok: false })
    expect(validarAccion({ op: 'abrir', programa: '  ' })).toMatchObject({ ok: false })
    expect(validarAccion({ op: 'captura', zona: [10, 10, 5, 20] })).toMatchObject({ ok: false })
    expect(validarAccion({ op: 'clic', x: 1, y: 1, con: 'q' })).toMatchObject({ ok: false })
    expect(validarAccion({ op: 'volar' })).toMatchObject({ ok: false })
    expect(validarAccion({ op: 'mover', x: Number.NaN, y: 1 })).toMatchObject({ ok: false })
  })
})

describe('teclas: de cualquier forma al nombre de X', () => {
  it('lee combinaciones, nombres y alias', () => {
    expect(leerTeclas('ctrl+shift+T')).toEqual({ ok: true, valor: [{ mods: ['ctrl', 'shift'], tecla: 't' }] })
    expect(leerTeclas('Return')).toEqual({ ok: true, valor: [{ mods: [], tecla: 'Return' }] })
    expect(leerTeclas('ENTER')).toEqual({ ok: true, valor: [{ mods: [], tecla: 'Return' }] })
    expect(leerTeclas('alt+f4')).toEqual({ ok: true, valor: [{ mods: ['alt'], tecla: 'F4' }] })
    expect(leerTeclas('CMD+ARROWLEFT')).toEqual({ ok: true, valor: [{ mods: ['super'], tecla: 'Left' }] })
    expect(leerTeclas('super')).toEqual({ ok: true, valor: [{ mods: [], tecla: 'Super_L' }] })
    expect(leerTeclas('ctrl++')).toEqual({ ok: true, valor: [{ mods: ['ctrl'], tecla: '+' }] })
    expect(leerTeclas('ctrl+a Delete')).toEqual({ ok: true, valor: [{ mods: ['ctrl'], tecla: 'a' }, { mods: [], tecla: 'Delete' }] })
    expect(leerTeclas('ctrl+')).toMatchObject({ ok: false })
    expect(leerTeclas('ctrl+nadadeesto')).toMatchObject({ ok: false })
  })
  it('keysyms: Latin-1 tal cual, el resto de Unicode con 0x01000000', () => {
    expect(keysymDeCaracter('a')).toBe(0x61)
    expect(keysymDeCaracter('ñ')).toBe(0xf1)
    expect(keysymDeCaracter('€')).toBe(0x010020ac)
    expect(keysymDeCaracter('\n')).toBe(0xff0d)
    expect(keysymDe('F12')).toBe(0xffc9)
    expect(keysymDe('Return')).toBe(0xff0d)
  })
})

describe('escalado entre la captura y la pantalla (mutantes: ejes cruzados, razón al revés, sin tope)', () => {
  const CAP = tamanoParaModelo(PANTALLA)   // 1024×640
  it('reduce sin deformar y nunca agranda', () => {
    expect(CAP).toEqual({ ancho: 1024, alto: 640 })
    expect(tamanoParaModelo({ ancho: 800, alto: 600 })).toEqual({ ancho: 800, alto: 600 })
    expect(tamanoParaModelo({ ancho: 1920, alto: 1080 }, { ancho: 1366, alto: 768 })).toEqual({ ancho: 1365, alto: 768 })
  })
  it('los bordes caen en los bordes y el centro en el centro', () => {
    expect(aPantalla({ x: 0, y: 0 }, CAP, PANTALLA)).toEqual({ x: 0, y: 0 })
    expect(aPantalla({ x: 1023, y: 639 }, CAP, PANTALLA)).toEqual({ x: 1279, y: 799 })
    expect(aPantalla({ x: 512, y: 320 }, CAP, PANTALLA)).toEqual({ x: 640, y: 400 })
    expect(aPantalla({ x: 1024, y: 640 }, CAP, PANTALLA)).toEqual({ x: 1279, y: 799 })   // el margen de redondeo no se sale
    // los ejes no se cruzan: una x grande con una y pequeña
    expect(aPantalla({ x: 800, y: 10 }, CAP, PANTALLA)).toEqual({ x: 1000, y: 13 })
    // ida y vuelta: casi el mismo punto (como mucho un píxel de la captura)
    const p = aCaptura(aPantalla({ x: 333, y: 222 }, CAP, PANTALLA), PANTALLA, CAP)
    expect(Math.abs(p.x - 333)).toBeLessThanOrEqual(1)
    expect(Math.abs(p.y - 222)).toBeLessThanOrEqual(1)
  })
  it('cada eje con su razón (aunque no fueran iguales)', () => {
    expect(aPantalla({ x: 100, y: 100 }, { ancho: 500, alto: 400 }, { ancho: 1000, alto: 400 })).toEqual({ x: 201, y: 100 })
    expect(aCaptura({ x: 201, y: 100 }, { ancho: 1000, alto: 400 }, { ancho: 500, alto: 400 })).toEqual({ x: 100, y: 100 })
  })
  it('a la misma escala, el mismo punto', () => {
    expect(aPantalla({ x: 417, y: 33 }, PANTALLA, PANTALLA)).toEqual({ x: 417, y: 33 })
  })
  it('pasa todas las coordenadas de la acción y rechaza lo que cae fuera de lo que vio', () => {
    expect(accionAPantalla({ op: 'arrastrar', desde: { x: 100, y: 100 }, x: 200, y: 50 }, CAP, PANTALLA))
      .toEqual({ ok: true, valor: { op: 'arrastrar', desde: { x: 125, y: 125 }, x: 250, y: 63 } })
    expect(accionAPantalla({ op: 'captura', zona: [0, 0, 512, 320] }, CAP, PANTALLA)).toEqual({ ok: true, valor: { op: 'captura', zona: [0, 0, 640, 400] } })
    expect(accionAPantalla({ op: 'clic', x: 1200, y: 10 }, CAP, PANTALLA)).toMatchObject({ ok: false })
    expect(accionAPantalla({ op: 'clic', x: 10, y: 700 }, CAP, PANTALLA)).toMatchObject({ ok: false })
    expect(accionAPantalla({ op: 'arrastrar', desde: { x: -50, y: 0 }, x: 1, y: 1 }, CAP, PANTALLA)).toMatchObject({ ok: false })
    expect(accionAPantalla({ op: 'clic', ref: 'e2' }, CAP, PANTALLA)).toEqual({ ok: true, valor: { op: 'clic', ref: 'e2' } })
  })
})

describe('Anthropic: computer_20251124 / computer_toolset_20260801', () => {
  it('traduce cada acción', () => {
    expect(desdeAnthropic({ action: 'screenshot' })).toEqual({ ok: true, valor: { op: 'captura' } })
    expect(desdeAnthropic({ action: 'zoom', region: [0, 0, 100, 50] })).toEqual({ ok: true, valor: { op: 'captura', zona: [0, 0, 100, 50] } })
    expect(desdeAnthropic({ action: 'left_click', coordinate: [10, 20] })).toEqual({ ok: true, valor: { op: 'clic', x: 10, y: 20, boton: 'izquierdo' } })
    expect(desdeAnthropic({ action: 'left_click', coordinate: [10, 20], text: 'shift' })).toEqual({ ok: true, valor: { op: 'clic', x: 10, y: 20, boton: 'izquierdo', con: 'shift' } })
    expect(desdeAnthropic({ action: 'right_click', coordinate: [1, 2] })).toMatchObject({ valor: { boton: 'derecho' } })
    expect(desdeAnthropic({ action: 'middle_click', coordinate: [1, 2] })).toMatchObject({ valor: { boton: 'central' } })
    expect(desdeAnthropic({ action: 'double_click', coordinate: [1, 2] })).toMatchObject({ valor: { op: 'clic', veces: 2 } })
    expect(desdeAnthropic({ action: 'triple_click', coordinate: [1, 2] })).toMatchObject({ valor: { op: 'clic', veces: 3 } })
    expect(desdeAnthropic({ action: 'mouse_move', coordinate: [5, 6] })).toEqual({ ok: true, valor: { op: 'mover', x: 5, y: 6 } })
    expect(desdeAnthropic({ action: 'left_click_drag', start_coordinate: [1, 2], coordinate: [30, 40] }))
      .toEqual({ ok: true, valor: { op: 'arrastrar', desde: { x: 1, y: 2 }, x: 30, y: 40 } })
    expect(desdeAnthropic({ action: 'type', text: 'hola' })).toEqual({ ok: true, valor: { op: 'escribir', texto: 'hola' } })
    expect(desdeAnthropic({ action: 'key', text: 'ctrl+s' })).toEqual({ ok: true, valor: { op: 'tecla', teclas: 'ctrl+s' } })
    expect(desdeAnthropic({ action: 'key', text: 'Down', repeat: 3 })).toEqual({ ok: true, valor: { op: 'tecla', teclas: 'Down', veces: 3 } })
    expect(desdeAnthropic({ action: 'scroll', coordinate: [5, 5], scroll_direction: 'up', scroll_amount: 2 }))
      .toEqual({ ok: true, valor: { op: 'desplazar', x: 5, y: 5, hacia: 'arriba', cantidad: 2 } })
    expect(desdeAnthropic({ action: 'wait', duration: 1.5 })).toEqual({ ok: true, valor: { op: 'esperar', ms: 1500 } })
  })
  it('lo que no tiene un equivalente seguro se dice, no se inventa', () => {
    for (const action of ['left_mouse_down', 'left_mouse_up', 'hold_key', 'cursor_position', 'volar']) expect(desdeAnthropic({ action })).toMatchObject({ ok: false })
    expect(desdeAnthropic({ action: 'left_click' })).toMatchObject({ ok: false })   // sin coordenadas
  })
  it('ida y vuelta: lo que sale vuelve igual', () => {
    const ida: AccionEscritorio[] = [
      { op: 'captura' }, { op: 'captura', zona: [1, 2, 3, 4] }, { op: 'mover', x: 1, y: 2 }, { op: 'clic', x: 1, y: 2, boton: 'izquierdo' },
      { op: 'clic', x: 1, y: 2, boton: 'derecho' }, { op: 'clic', x: 1, y: 2, boton: 'izquierdo', veces: 2 }, { op: 'clic', x: 1, y: 2, boton: 'izquierdo', veces: 3 },
      { op: 'arrastrar', desde: { x: 1, y: 2 }, x: 3, y: 4 }, { op: 'escribir', texto: 'x' }, { op: 'tecla', teclas: 'ctrl+s' },
      { op: 'desplazar', x: 1, y: 1, hacia: 'izquierda', cantidad: 4 }, { op: 'esperar', ms: 2000 },
    ]
    for (const a of ida) expect(desdeAnthropic(haciaAnthropic(a)!), JSON.stringify(a)).toEqual({ ok: true, valor: a })
    expect(haciaAnthropic({ op: 'abrir', programa: 'xterm' })).toBeNull()
    expect(haciaAnthropic({ op: 'clic', ref: 'e1' })).toBeNull()
  })
})

describe('OpenAI: computer_use', () => {
  it('traduce cada acción', () => {
    expect(desdeOpenAI({ type: 'click', button: 'left', x: 1, y: 2 })).toEqual({ ok: true, valor: { op: 'clic', x: 1, y: 2, boton: 'izquierdo' } })
    expect(desdeOpenAI({ type: 'click', button: 'right', x: 1, y: 2, keys: ['CTRL'] })).toEqual({ ok: true, valor: { op: 'clic', x: 1, y: 2, boton: 'derecho', con: 'ctrl' } })
    expect(desdeOpenAI({ type: 'click', button: 'wheel', x: 1, y: 2 })).toMatchObject({ valor: { boton: 'central' } })
    expect(desdeOpenAI({ type: 'click', button: 'back', x: 1, y: 2 })).toMatchObject({ ok: false })
    expect(desdeOpenAI({ type: 'double_click', x: 1, y: 2 })).toMatchObject({ valor: { op: 'clic', veces: 2 } })
    expect(desdeOpenAI({ type: 'drag', path: [{ x: 1, y: 1 }, { x: 5, y: 5 }, { x: 9, y: 9 }] })).toEqual({ ok: true, valor: { op: 'arrastrar', desde: { x: 1, y: 1 }, x: 9, y: 9 } })
    expect(desdeOpenAI({ type: 'drag', path: [{ x: 1, y: 1 }] })).toMatchObject({ ok: false })
    expect(desdeOpenAI({ type: 'keypress', keys: ['CTRL', 'C'] })).toEqual({ ok: true, valor: { op: 'tecla', teclas: 'CTRL+C' } })
    expect(desdeOpenAI({ type: 'move', x: 3, y: 4 })).toEqual({ ok: true, valor: { op: 'mover', x: 3, y: 4 } })
    expect(desdeOpenAI({ type: 'screenshot' })).toEqual({ ok: true, valor: { op: 'captura' } })
    expect(desdeOpenAI({ type: 'type', text: 'hola' })).toEqual({ ok: true, valor: { op: 'escribir', texto: 'hola' } })
    expect(desdeOpenAI({ type: 'wait' })).toEqual({ ok: true, valor: { op: 'esperar', ms: 1000 } })
  })
  it('el desplazamiento en píxeles pasa a muescas, con su sentido', () => {
    expect(desdeOpenAI({ type: 'scroll', x: 5, y: 5, scrollX: 0, scrollY: 300 })).toMatchObject({ valor: { hacia: 'abajo', cantidad: 3 } })
    expect(desdeOpenAI({ type: 'scroll', x: 5, y: 5, scrollX: 0, scrollY: -100 })).toMatchObject({ valor: { hacia: 'arriba', cantidad: 1 } })
    expect(desdeOpenAI({ type: 'scroll', x: 5, y: 5, scrollX: -250, scrollY: 10 })).toMatchObject({ valor: { hacia: 'izquierda', cantidad: 3 } })
    expect(desdeOpenAI({ type: 'scroll', x: 5, y: 5, scrollX: 0, scrollY: 20 })).toMatchObject({ valor: { cantidad: 1 } })
  })
  it('ida y vuelta, y la tecla en su nombre de OpenAI', () => {
    expect(haciaOpenAI({ op: 'tecla', teclas: 'ctrl+Return' })).toEqual({ type: 'keypress', keys: ['CTRL', 'ENTER'] })
    expect(haciaOpenAI({ op: 'desplazar', x: 1, y: 1, hacia: 'arriba', cantidad: 2 })).toEqual({ type: 'scroll', x: 1, y: 1, scrollX: 0, scrollY: -200 })
    const ida: AccionEscritorio[] = [{ op: 'captura' }, { op: 'mover', x: 1, y: 2 }, { op: 'clic', x: 1, y: 2, boton: 'derecho' },
      { op: 'clic', x: 1, y: 2, boton: 'izquierdo', veces: 2 }, { op: 'arrastrar', desde: { x: 1, y: 2 }, x: 3, y: 4 }, { op: 'escribir', texto: 'x' },
      { op: 'desplazar', x: 1, y: 1, hacia: 'derecha', cantidad: 4 }]
    for (const a of ida) expect(desdeOpenAI(haciaOpenAI(a)!), JSON.stringify(a)).toEqual({ ok: true, valor: a })
    expect(haciaOpenAI({ op: 'clic', x: 1, y: 1, veces: 3 })).toBeNull()
    expect(haciaOpenAI({ op: 'abrir', programa: 'x' })).toBeNull()
  })
})

describe('leer lo que diga la IA, en el formato que venga', () => {
  it('neutral, Anthropic u OpenAI', () => {
    expect(leerAccionCualquiera({ op: 'clic', x: 1, y: 2 })).toEqual({ ok: true, valor: { op: 'clic', x: 1, y: 2 } })
    expect(leerAccionCualquiera({ action: 'left_click', coordinate: [1, 2] })).toMatchObject({ ok: true, valor: { op: 'clic', x: 1, y: 2 } })
    expect(leerAccionCualquiera({ type: 'click', button: 'left', x: 1, y: 2 })).toMatchObject({ ok: true, valor: { op: 'clic', x: 1, y: 2 } })
    expect(leerAccionCualquiera({ x: 1 })).toMatchObject({ ok: false })
    expect(leerAccionCualquiera('clic')).toMatchObject({ ok: false })
  })
  it('la línea del rastro, y el texto oculto cuando toca', () => {
    expect(lineaDe({ op: 'clic', x: 3, y: 4, veces: 2 })).toBe('doble clic en (3, 4)')
    expect(lineaDe({ op: 'escribir', texto: 'mi-clave' }, { ocultarTexto: true })).toBe('escribir 8 caracteres (ocultos)')
    expect(lineaDe({ op: 'escribir', texto: 'mi-clave' }, { ocultarTexto: true })).not.toContain('mi-clave')
  })
})
