import { describe, expect, it } from 'vitest'
import { leerTeclas } from './acciones'
import { esSecreto, permisoDe, teclaPeligrosa, type ContextoPermiso } from './permiso'
import type { ElementoArbol } from './tipos'

const CLAVE_FALSA = 'clave-de-mentira-1234'
const ctx = (c: Partial<ContextoPermiso> = {}): ContextoPermiso => ({ declarada: true, programas: ['xmessage'], secretos: [CLAVE_FALSA], ...c })
const campo = (e: Partial<ElementoArbol> = {}): ElementoArbol => ({ ref: 'e1', rol: 'text', nombre: 'Usuario', estados: [], ...e })
const comb = (s: string) => { const r = leerTeclas(s); if (!r.ok) throw new Error(r.error); return r.valor[0] }

describe('sin declarar el escritorio, todo pregunta (una vez: luego la sesión cuenta como declarada)', () => {
  it('cualquier acción, también una captura', () => {
    for (const a of [{ op: 'captura' }, { op: 'clic', x: 1, y: 1 }, { op: 'escribir', texto: 'hola' }, { op: 'abrir', programa: 'xmessage' }] as const)
      expect(permisoDe(a, ctx({ declarada: false })), a.op).toMatchObject({ tipo: 'pregunta', clase: 'escritorio' })
  })
  it('declarada, lo corriente pasa libre', () => {
    expect(permisoDe({ op: 'clic', x: 1, y: 1 }, ctx())).toEqual({ tipo: 'libre' })
    expect(permisoDe({ op: 'escribir', texto: 'hola' }, ctx())).toEqual({ tipo: 'libre' })
    expect(permisoDe({ op: 'tecla', teclas: 'ctrl+s' }, ctx())).toEqual({ tipo: 'libre' })
    expect(permisoDe({ op: 'captura' }, ctx())).toEqual({ tipo: 'libre' })
  })
})

describe('lo que no se hace nunca, ni declarado ni con permiso', () => {
  it('teclear una clave del llavero o algo con forma de clave', () => {
    expect(permisoDe({ op: 'escribir', texto: `mi clave es ${CLAVE_FALSA}` }, ctx())).toMatchObject({ tipo: 'nunca' })
    expect(permisoDe({ op: 'escribir', texto: `export X=sk-ant-${'a'.repeat(30)}` }, ctx())).toMatchObject({ tipo: 'nunca' })
    // va antes que la pregunta de declarar: no se llega a preguntar
    expect(permisoDe({ op: 'escribir', texto: CLAVE_FALSA }, ctx({ declarada: false }))).toMatchObject({ tipo: 'nunca' })
  })
  it('abrir un programa que pide privilegios, aunque venga con ruta o esté en la lista', () => {
    expect(permisoDe({ op: 'abrir', programa: 'sudo', args: ['ls'] }, ctx())).toMatchObject({ tipo: 'nunca' })
    expect(permisoDe({ op: 'abrir', programa: '/usr/bin/pkexec' }, ctx({ programas: ['/usr/bin/pkexec'] }))).toMatchObject({ tipo: 'nunca' })
    expect(permisoDe({ op: 'abrir', programa: 'xmessage', args: [CLAVE_FALSA] }, ctx())).toMatchObject({ tipo: 'nunca' })
  })
})

describe('abrir: solo lo de la lista se abre sin preguntar', () => {
  it('por nombre', () => {
    expect(permisoDe({ op: 'abrir', programa: 'xmessage' }, ctx())).toEqual({ tipo: 'libre' })
    expect(permisoDe({ op: 'abrir', programa: 'xterm' }, ctx())).toMatchObject({ tipo: 'pregunta', clase: 'programa' })
  })
  it('una ruta solo vale si está tal cual: «/tmp/x/xmessage» no se cuela por llamarse igual', () => {
    expect(permisoDe({ op: 'abrir', programa: '/tmp/x/xmessage' }, ctx())).toMatchObject({ tipo: 'pregunta', clase: 'programa' })
    expect(permisoDe({ op: 'abrir', programa: '/usr/bin/xmessage' }, ctx({ programas: ['/usr/bin/xmessage'] }))).toEqual({ tipo: 'libre' })
  })
})

describe('campos de contraseña (si el árbol lo sabe)', () => {
  it('escribir en el campo con el foco o en el de la ref', () => {
    const clave = campo({ ref: 'e4', rol: 'password text', nombre: 'Contraseña', estados: ['focused', 'secure'] })
    expect(permisoDe({ op: 'escribir', texto: 'x' }, ctx({ foco: clave }))).toMatchObject({ tipo: 'pregunta', clase: 'campo-sensible' })
    expect(permisoDe({ op: 'escribir', texto: 'x', ref: 'e4' }, ctx({ elemento: clave }))).toMatchObject({ tipo: 'pregunta', clase: 'campo-sensible' })
    expect(permisoDe({ op: 'escribir', texto: 'x' }, ctx({ foco: campo() }))).toEqual({ tipo: 'libre' })
    // con ref, manda el elemento de la ref, no el foco
    expect(permisoDe({ op: 'escribir', texto: 'x', ref: 'e1' }, ctx({ foco: clave, elemento: campo() }))).toEqual({ tipo: 'libre' })
  })
  it('enviarlo con Intro', () => {
    const clave = campo({ estados: ['secure', 'focused'] })
    expect(permisoDe({ op: 'tecla', teclas: 'Return' }, ctx({ foco: clave }))).toMatchObject({ tipo: 'pregunta', clase: 'tecla-envia' })
    expect(permisoDe({ op: 'tecla', teclas: 'Return' }, ctx({ foco: campo() }))).toEqual({ tipo: 'libre' })
  })
  it('se reconoce por el estado «secure» o por el rol', () => {
    expect(esSecreto(campo({ estados: ['secure'] }))).toBe(true)
    expect(esSecreto(campo({ rol: 'passwordfield' }))).toBe(true)
    expect(esSecreto(campo())).toBe(false)
    expect(esSecreto(null)).toBe(false)
  })
})

describe('botones que no se deshacen (por su ref)', () => {
  it('pulsar «Enviar» o «Borrar» pregunta; «Abrir» no', () => {
    expect(permisoDe({ op: 'clic', ref: 'e2' }, ctx({ elemento: campo({ rol: 'push button', nombre: 'Enviar' }) }))).toMatchObject({ tipo: 'pregunta', clase: 'boton' })
    expect(permisoDe({ op: 'clic', ref: 'e2' }, ctx({ elemento: campo({ rol: 'push button', nombre: 'Delete' }) }))).toMatchObject({ tipo: 'pregunta', clase: 'boton' })
    expect(permisoDe({ op: 'clic', ref: 'e2' }, ctx({ elemento: campo({ rol: 'push button', nombre: 'Abrir' }) }))).toEqual({ tipo: 'libre' })
  })
})

describe('teclas peligrosas (las de agent-desktop y las que no se deshacen)', () => {
  it('las del sistema', () => {
    for (const s of ['alt+F4', 'alt+F2', 'alt+Tab', 'super+l', 'super+d', 'ctrl+alt+t', 'ctrl+alt+BackSpace', 'ctrl+alt+Delete', 'ctrl+alt+F3', 'ctrl+alt+l', 'super'])
      expect(teclaPeligrosa(comb(s)), s).not.toBeNull()
  })
  it('las que no se deshacen', () => {
    for (const s of ['shift+Delete', 'ctrl+Return', 'ctrl+q', 'CTRL+ENTER']) expect(teclaPeligrosa(comb(s)), s).not.toBeNull()
  })
  it('y las de todos los días no', () => {
    for (const s of ['ctrl+s', 'ctrl+c', 'Return', 'Tab', 'alt+f', 'Delete', 'F4', 'ctrl+F4', 'shift+Tab', 'a']) expect(teclaPeligrosa(comb(s)), s).toBeNull()
  })
  it('una peligrosa en una secuencia también pregunta', () => {
    expect(permisoDe({ op: 'tecla', teclas: 'ctrl+a shift+Delete' }, ctx())).toMatchObject({ tipo: 'pregunta', clase: 'tecla-peligrosa' })
  })
})
