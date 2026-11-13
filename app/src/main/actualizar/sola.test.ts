import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  anotarHecha, descargaSola, ESPERA_LISTA_MS, esperarTurno, formaDeInstalar, instalaAlSalir, leerAlArrancar, MARGEN_PROGRAMADA_MS, momentoDeInstalar,
  pedirRelanzar, QUIETO_S, tomarRelanzar, type Momento,
} from './sola'

describe('cómo se instala en cada sistema', () => {
  it('sin empaquetar, nada: esa Esme se actualiza con git', () => {
    for (const plataforma of ['linux', 'win32', 'darwin'] as const) expect(formaDeInstalar({ plataforma, empaquetada: false, appimage: '/x.AppImage' })).toBe('no')
  })
  it('Windows: el instalador por usuario no pide permiso, así que en silencio', () => {
    expect(formaDeInstalar({ plataforma: 'win32', empaquetada: true })).toBe('silenciosa')
  })
  it('macOS: en silencio si va firmada; sin la firma de Apple, por la web', () => {
    expect(formaDeInstalar({ plataforma: 'darwin', empaquetada: true })).toBe('silenciosa')
    expect(formaDeInstalar({ plataforma: 'darwin', empaquetada: true, porLaWeb: 'Sin firma de Apple.' })).toBe('web')
  })
  it('Linux: una AppImage se cambia sola; un .deb pide la contraseña; otra cosa, no se puede', () => {
    expect(formaDeInstalar({ plataforma: 'linux', empaquetada: true, appimage: '/home/a/Esme.AppImage' })).toBe('silenciosa')
    expect(formaDeInstalar({ plataforma: 'linux', empaquetada: true, paqueteLinux: 'deb\n' })).toBe('con-permiso')
    expect(formaDeInstalar({ plataforma: 'linux', empaquetada: true, paqueteLinux: 'rpm' })).toBe('con-permiso')
    expect(formaDeInstalar({ plataforma: 'linux', empaquetada: true, paqueteLinux: 'snap' })).toBe('no')
    expect(formaDeInstalar({ plataforma: 'linux', empaquetada: true })).toBe('no')
  })
  it('Windows instalada «para todos»: no puede escribir en su carpeta, actualizar pide permiso de administrador y se pregunta antes', () => {
    expect(formaDeInstalar({ plataforma: 'win32', empaquetada: true, carpetaEscribible: false })).toBe('con-permiso')
    expect(formaDeInstalar({ plataforma: 'win32', empaquetada: true, carpetaEscribible: true })).toBe('silenciosa')
  })
  it('una AppImage en una carpeta donde Esme no puede escribir no se cambia desde aquí', () => {
    expect(formaDeInstalar({ plataforma: 'linux', empaquetada: true, appimage: '/opt/Esme.AppImage', carpetaEscribible: false })).toBe('no')
    expect(formaDeInstalar({ plataforma: 'linux', empaquetada: true, appimage: '/opt/Esme.AppImage', carpetaEscribible: true })).toBe('silenciosa')
  })
  it('se descarga sola solo si luego se podrá instalar desde aquí, y al salir se instala solo lo silencioso', () => {
    expect(descargaSola('sola', 'silenciosa')).toBe(true)
    expect(descargaSola('sola', 'con-permiso')).toBe(true)
    expect(descargaSola('sola', 'web')).toBe(false)
    expect(descargaSola('sola', 'no')).toBe(false)
    expect(descargaSola('preguntar', 'silenciosa')).toBe(false)
    expect(instalaAlSalir('sola', 'silenciosa')).toBe(true)
    expect(instalaAlSalir('sola', 'con-permiso')).toBe(false)
    expect(instalaAlSalir('preguntar', 'silenciosa')).toBe(false)
  })
})

describe('el momento de reiniciar para instalar', () => {
  const AHORA = 10_000_000
  const base: Momento = { modo: 'sola', forma: 'silenciosa', taller: 0, proximaProgramada: null, ventanaVisible: false, quietoS: 0, listaDesde: AHORA - ESPERA_LISTA_MS, ahora: AHORA }
  it('sin ventana y sin nada trabajando, sí', () => {
    expect(momentoDeInstalar(base)).toEqual({ instalar: true })
  })
  it('con una tarea del Taller trabajando, nunca', () => {
    expect(momentoDeInstalar({ ...base, taller: 1 })).toEqual({ instalar: false, por: 'taller' })
  })
  it('con algo programado a punto de empezar, no; con margen, sí', () => {
    expect(momentoDeInstalar({ ...base, proximaProgramada: AHORA + MARGEN_PROGRAMADA_MS - 1 })).toEqual({ instalar: false, por: 'programada' })
    expect(momentoDeInstalar({ ...base, proximaProgramada: AHORA + MARGEN_PROGRAMADA_MS })).toEqual({ instalar: true })
  })
  it('con la ventana abierta y el ordenador en uso, no; quieto 10 minutos, sí', () => {
    expect(momentoDeInstalar({ ...base, ventanaVisible: true, quietoS: QUIETO_S - 1 })).toEqual({ instalar: false, por: 'en-uso' })
    expect(momentoDeInstalar({ ...base, ventanaVisible: true, quietoS: QUIETO_S })).toEqual({ instalar: true })
  })
  it('recién descargada espera un minuto', () => {
    expect(momentoDeInstalar({ ...base, listaDesde: AHORA - ESPERA_LISTA_MS + 1 })).toEqual({ instalar: false, por: 'recien' })
  })
  it('en modo «preguntar», o si instalar pide contraseña o va por la web, nunca sola', () => {
    expect(momentoDeInstalar({ ...base, modo: 'preguntar' })).toEqual({ instalar: false, por: 'modo' })
    expect(momentoDeInstalar({ ...base, forma: 'con-permiso' })).toEqual({ instalar: false, por: 'forma' })
    expect(momentoDeInstalar({ ...base, forma: 'web' })).toEqual({ instalar: false, por: 'forma' })
  })
})

describe('lo que sobrevive al reinicio', () => {
  const carpeta = () => mkdtempSync(join(tmpdir(), 'esme-sola-'))
  const HORA = 60 * 60 * 1000
  const T = Date.parse('2026-11-13T08:00:00.000Z')

  it('la nueva avisa una vez de que se actualizó, con sus notas, y el fichero se queda para el informe de fallos', () => {
    const c = carpeta()
    anotarHecha(c, { de: '0.1.1', a: '0.2.0', cuando: new Date(T).toISOString(), notas: '- Se actualiza sola.' })
    expect(leerAlArrancar(c, '0.2.0', T + HORA)).toEqual({ que: 'actualizada', de: '0.1.1', a: '0.2.0', notas: '- Se actualiza sola.' })
    expect(leerAlArrancar(c, '0.2.0', T + 2 * HORA)).toEqual({ que: 'nada' })
    const h = JSON.parse(readFileSync(join(c, 'hecha.json'), 'utf8'))
    // `cuando` pasa a ser el primer arranque de la nueva: desde ahí cuentan las 24 h del informe de fallos
    expect(h).toMatchObject({ de: '0.1.1', a: '0.2.0', cuando: new Date(T + HORA).toISOString(), avisada: true })
  })
  it('instalada al salir y abierta días después: avisa igual, y las 24 h cuentan desde ese primer arranque', () => {
    const c = carpeta()
    anotarHecha(c, { de: '0.1.1', a: '0.2.0', cuando: new Date(T).toISOString(), notas: '' })
    expect(leerAlArrancar(c, '0.2.0', T + 72 * HORA)).toMatchObject({ que: 'actualizada', a: '0.2.0' })
    expect(leerAlArrancar(c, '0.2.0', T + 80 * HORA)).toEqual({ que: 'nada' })
    expect(existsSync(join(c, 'hecha.json'))).toBe(true)
  })
  it('si sigue la versión de antes, la instalación no se hizo y se dice', () => {
    const c = carpeta()
    anotarHecha(c, { de: '0.1.1', a: '0.2.0', cuando: new Date(T).toISOString(), notas: '' })
    expect(leerAlArrancar(c, '0.1.1', T + HORA)).toEqual({ que: 'no-se-instalo', a: '0.2.0' })
    expect(existsSync(join(c, 'hecha.json'))).toBe(false)
  })
  it('si corre una tercera versión (vino otra después), no se acusa a nadie', () => {
    const c = carpeta()
    anotarHecha(c, { de: '0.1.1', a: '0.2.0', cuando: new Date(T).toISOString(), notas: '' })
    expect(leerAlArrancar(c, '0.3.0', T + HORA)).toEqual({ que: 'nada' })
    expect(existsSync(join(c, 'hecha.json'))).toBe(false)
  })
  it('24 h después del primer arranque de la nueva, el fichero se borra', () => {
    const c = carpeta()
    anotarHecha(c, { de: '0.1.1', a: '0.2.0', cuando: new Date(T).toISOString(), notas: '' })
    leerAlArrancar(c, '0.2.0', T + HORA)
    expect(leerAlArrancar(c, '0.2.0', T + 24 * HORA)).toEqual({ que: 'nada' })
    expect(existsSync(join(c, 'hecha.json'))).toBe(true)
    expect(leerAlArrancar(c, '0.2.0', T + 26 * HORA)).toEqual({ que: 'nada' })
    expect(existsSync(join(c, 'hecha.json'))).toBe(false)
  })
  it('un hecha.json roto no rompe el arranque', () => {
    const c = carpeta()
    writeFileSync(join(c, 'hecha.json'), '{no es json')
    expect(leerAlArrancar(c, '0.2.0', T)).toEqual({ que: 'nada' })
    writeFileSync(join(c, 'hecha.json'), '{"a":3}')
    expect(leerAlArrancar(c, '0.2.0', T)).toEqual({ que: 'nada' })
    expect(existsSync(join(c, 'hecha.json'))).toBe(false)
  })
  it('relanzar sin ventana vale una vez y caduca a los 15 minutos', () => {
    const c = carpeta()
    pedirRelanzar(c, { oculta: true, ahora: T })
    expect(tomarRelanzar(c, T + 60_000)).toEqual({ oculta: true })
    expect(tomarRelanzar(c, T + 60_000)).toBeNull()
    pedirRelanzar(c, { oculta: true, ahora: T })
    expect(tomarRelanzar(c, T + 16 * 60_000)).toBeNull()
    expect(existsSync(join(c, 'relanzar.json'))).toBe(false)
    pedirRelanzar(c, { oculta: false, ahora: T })
    expect(tomarRelanzar(c, T + 1000)).toEqual({ oculta: false })
  })
})

describe('esperar el turno tras relanzarse', () => {
  it('lo consigue en cuanto la vieja suelta, y no espera de más', () => {
    let intentos = 0; const dormido: number[] = []
    expect(esperarTurno(() => ++intentos === 3, { maxMs: 15_000, dormir: (ms) => dormido.push(ms) })).toBe(true)
    expect(dormido).toEqual([250, 250, 250])
  })
  it('si la vieja no se va, se rinde al llegar al tope', () => {
    let intentos = 0; let total = 0
    expect(esperarTurno(() => { intentos++; return false }, { maxMs: 1_000, pasoMs: 250, dormir: (ms) => { total += ms } })).toBe(false)
    expect(intentos).toBe(4)
    expect(total).toBe(1_000)
  })
})
