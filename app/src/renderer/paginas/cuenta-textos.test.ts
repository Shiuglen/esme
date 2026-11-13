import { describe, expect, it } from 'vitest'
import type { EstadoActualizar } from '../lib/faro'
import { codigoParaLeer, comoConectar, comoTerminar, eligeModo, hace, nombreCanal, quedan, SIN_LLAVERO, vistaActualizar, vistaFuera } from './cuenta-textos'

const AHORA = Date.UTC(2026, 9, 31, 12)
const base = { actual: '0.2.0', canal: 'estable', canales: ['estable'], comprobado: null, instalable: true, web: null } as const
const e = (f: Partial<EstadoActualizar> & { estado: EstadoActualizar['estado'] }) => ({ ...base, ...f }) as EstadoActualizar

describe('hace', () => {
  it('dice cuánto hace con palabras', () => {
    expect(hace(null, AHORA)).toBe('aún no')
    expect(hace(AHORA - 20_000, AHORA)).toBe('ahora mismo')
    expect(hace(AHORA - 60_000, AHORA)).toBe('hace 1 minuto')
    expect(hace(AHORA - 5 * 60_000, AHORA)).toBe('hace 5 minutos')
    expect(hace(AHORA - 3 * 3_600_000, AHORA)).toBe('hace 3 horas')
    expect(hace(AHORA - 26 * 3_600_000, AHORA)).toBe('hace 1 día')
    expect(hace(AHORA + 60_000, AHORA)).toBe('ahora mismo')
  })
})

describe('las actualizaciones, contadas', () => {
  it('al día: tu versión, cuándo se miró y el botón de mirar', () => {
    const v = vistaActualizar(e({ estado: 'al-dia', comprobado: AHORA - 3 * 3_600_000 }), AHORA)
    expect(v.titulo).toBe('Estás al día: 0.2.0')
    expect(v.detalle).toBe('Se comprobó hace 3 horas.')
    expect(v.accion).toEqual({ tipo: 'buscar', texto: 'Buscar ahora' })
    expect(vistaActualizar(e({ estado: 'al-dia', nota: 'Aún no hay versiones de Esme para tu sistema.' }), AHORA).detalle).toBe('Aún no hay versiones de Esme para tu sistema.')
  })
  it('sin llave o sin Faro no hay botón: no hay nada que se pueda comprobar', () => {
    expect(vistaActualizar(e({ estado: 'sin-llave' }), AHORA).accion).toBeNull()
    expect(vistaActualizar(e({ estado: 'sin-faro' }), AHORA).accion).toBeNull()
  })
  it('una versión nueva se descarga solo si esta Esme se puede actualizar sola', () => {
    expect(vistaActualizar(e({ estado: 'disponible', version: '0.3.0', notas: '' }), AHORA)).toMatchObject({ titulo: 'Hay una versión nueva: 0.3.0', accion: { tipo: 'descargar', texto: 'Descargar' } })
    const desdeCodigo = vistaActualizar(e({ estado: 'disponible', version: '0.3.0', notas: '', instalable: false }), AHORA)
    expect(desdeCodigo.accion).toMatchObject({ tipo: 'descargar', desactivada: true })
    expect(desdeCodigo.detalle).toMatch(/git/)
  })
  it('si esta Esme se actualiza desde la web (macOS sin firmar), el botón lleva a la web y dice por qué', () => {
    const v = vistaActualizar(e({ estado: 'disponible', version: '0.3.0', notas: '', web: 'Sin la firma de Apple, desde la web.' }), AHORA)
    expect(v).toMatchObject({ titulo: 'Hay una versión nueva: 0.3.0', detalle: 'Sin la firma de Apple, desde la web.', accion: { tipo: 'web', texto: 'Descargar desde la web' }, tono: 'atencion' })
    expect(v.accion?.desactivada).toBeFalsy()
  })
  it('descargando enseña el progreso', () => {
    expect(vistaActualizar(e({ estado: 'descargando', version: '0.3.0', porcentaje: 42 }), AHORA)).toMatchObject({ titulo: 'Descargando 0.3.0…', progreso: 42, accion: null })
  })
  it('lista y en modo «solas»: dice que se instalará sola, y se puede adelantar', () => {
    const v = vistaActualizar(e({ estado: 'lista', version: '0.3.0', notas: '', taller: 0, modo: 'sola', forma: 'silenciosa' }), AHORA)
    expect(v).toMatchObject({ titulo: 'La 0.3.0 está lista', detalle: 'Se instalará sola en cuanto no estés usando Esme, o al salir.', accion: { tipo: 'instalar', texto: 'Reiniciar ahora' }, tono: 'normal' })
    const ocupada = vistaActualizar(e({ estado: 'lista', version: '0.3.0', notas: '', taller: 1, modo: 'sola', forma: 'silenciosa' }), AHORA)
    expect(ocupada.detalle).toMatch(/cuando tu equipo termine/)
    expect(ocupada.accion?.desactivada).toBe(true)
  })
  it('lista con un .deb: avisa de que pedirá tu contraseña y nunca dice que se instalará sola', () => {
    const v = vistaActualizar(e({ estado: 'lista', version: '0.3.0', notas: '', taller: 0, modo: 'sola', forma: 'con-permiso' }), AHORA)
    expect(v.detalle).toMatch(/contraseña/)
    expect(v.detalle).not.toMatch(/sola/)
    expect(v.accion).toEqual({ tipo: 'instalar', texto: 'Reiniciar e instalar' })
  })
  it('elegir «solas» o «preguntarme» solo si esta Esme instala desde aquí', () => {
    expect(eligeModo({ instalable: true, forma: 'silenciosa' })).toBe(true)
    expect(eligeModo({ instalable: true, forma: 'con-permiso' })).toBe(true)
    expect(eligeModo({ instalable: true, forma: 'web' })).toBe(false)
    expect(eligeModo({ instalable: false, forma: 'silenciosa' })).toBe(false)
  })
  it('lista: reiniciar, salvo con tareas del Taller en marcha', () => {
    expect(vistaActualizar(e({ estado: 'lista', version: '0.3.0', notas: '', taller: 0 }), AHORA).accion).toEqual({ tipo: 'instalar', texto: 'Reiniciar e instalar' })
    const ocupada = vistaActualizar(e({ estado: 'lista', version: '0.3.0', notas: '', taller: 2 }), AHORA)
    expect(ocupada.accion).toMatchObject({ tipo: 'instalar', desactivada: true })
    expect(ocupada.detalle).toBe('Tu equipo tiene 2 tareas trabajando: reinicia cuando terminen.')
    expect(vistaActualizar(e({ estado: 'lista', version: '0.3.0', notas: '', taller: 1 }), AHORA).detalle).toBe('Tu equipo tiene 1 tarea trabajando: reinicia cuando termine.')
  })
  it('un error se dice tal cual y se puede reintentar', () => {
    expect(vistaActualizar(e({ estado: 'error', motivo: 'No se llega al Faro.' }), AHORA)).toMatchObject({ tono: 'peligro', detalle: 'No se llega al Faro.', accion: { tipo: 'buscar', texto: 'Reintentar' } })
  })
})

describe('los canales', () => {
  it('tienen nombre y lo que significan', () => {
    expect(nombreCanal('estable').nombre).toBe('Estable')
    expect(nombreCanal('beta').pista).toMatch(/antes/i)
    expect(nombreCanal('dev').nombre).toBe('Dev')
  })
})

describe('fuera de la cuenta, según por qué', () => {
  it('sin causa, la invitación de siempre', () => {
    expect(vistaFuera(undefined)).toMatchObject({ titulo: 'Entra con tu cuenta', boton: 'Entrar con el navegador', tono: 'normal' })
  })
  it('se acabó el tiempo (con un clic o con un código): se vuelve a intentar, sin hablar de un código que quizá no hubo', () => {
    const v = vistaFuera('caducado')
    expect(v).toMatchObject({ titulo: 'Se acabó el tiempo', boton: 'Volver a intentarlo', tono: 'atencion' })
    expect(`${v.titulo} ${v.texto} ${v.boton}`).not.toMatch(/código/)
  })
  it('la sesión se cerró desde otro sitio: volver a entrar, y lo tuyo sigue aquí', () => {
    const v = vistaFuera('revocada')
    expect(v).toMatchObject({ titulo: 'Tu sesión se cerró', boton: 'Volver a entrar', tono: 'atencion' })
    expect(v.texto).toMatch(/sigue/)
  })
  it('dijiste que no, era de otro Faro, o el Faro no se enteró de que saliste', () => {
    expect(vistaFuera('denegado').titulo).toBe('No se conectó')
    expect(vistaFuera('otro-faro').boton).toBe('Entrar en este Faro')
    expect(vistaFuera('no-revocada')).toMatchObject({ titulo: 'Has salido', sesiones: true })
    expect(vistaFuera('rechazado').tono).toBe('peligro')
  })
  it('saliste de tu cuenta en el navegador antes de que Esme entrara: no es un «no», se vuelve a intentar sin salir', () => {
    const v = vistaFuera('anulada')
    expect(v).toMatchObject({ titulo: 'No llegó a conectarse', boton: 'Volver a intentarlo', tono: 'atencion' })
    expect(v.texto).toMatch(/no salgas/)
    expect(v.texto).not.toMatch(/dijiste que no/i)
  })
})

describe('entrar con un clic', () => {
  it('dice qué pulsar en el Faro, con el botón como se llama allí, y que no hay nada que escribir', () => {
    const abierto = comoTerminar(true, 'faro.esme.app')
    expect(abierto).toContain('«Entrar en Esme»')
    expect(abierto).toContain('faro.esme.app')   // para comprobar que el navegador está en tu Faro
    expect(abierto).toMatch(/sin escribir nada/)
    expect(abierto).not.toMatch(/código/)
    expect(comoTerminar(false, 'faro.esme.app')).toMatch(/No se pudo abrir el navegador/)
    expect(comoTerminar(false, 'faro.esme.app')).toContain('«Entrar en Esme»')
    expect(comoTerminar(false, 'faro.esme.app')).toContain('faro.esme.app')
  })
})

describe('el código del dispositivo', () => {
  it('se lee letra a letra (para un lector de pantalla) y se dice cuánto le queda', () => {
    expect(codigoParaLeer('BCDF-GHJK')).toBe('B C D F, G H J K')
    expect(quedan(AHORA + 9.5 * 60_000, AHORA)).toBe('caduca en 10 minutos')
    expect(quedan(AHORA + 50_000, AHORA)).toBe('caduca en menos de un minuto')
    expect(quedan(AHORA - 1, AHORA)).toBe('ha caducado')
  })

  it('dice qué hacer en el Faro con los botones como se llaman allí («Seguir» y luego «Sí, conectar»)', () => {
    const abierto = comoConectar(true)
    expect(abierto).toMatch(/escribe allí este código/)
    expect(abierto).toContain('«Seguir»')
    expect(abierto).toContain('«Sí, conectar»')
    expect(abierto).not.toContain('«Conectar»')
    expect(comoConectar(false)).toMatch(/abre la página del Faro/)
    expect(comoConectar(false)).toContain('«Sí, conectar»')
  })
})

describe('sin llavero en el sistema', () => {
  it('lo dice en una frase, sin alarma y con qué hacer', () => {
    expect(SIN_LLAVERO).toMatch(/^Tu sistema no tiene llavero: la sesión dura hasta que cierres Esme\./)
    expect(SIN_LLAVERO).toMatch(/GNOME Keyring o KWallet/)
    expect(SIN_LLAVERO).not.toMatch(/peligro|insegur|cuidado|riesgo|!/i)
    expect(SIN_LLAVERO).not.toMatch(/—/)
  })
  it('no promete que la sesión de ahora se guarde al reiniciar: vive en memoria, y al volver a abrir Esme hay que entrar', () => {
    expect(SIN_LLAVERO).not.toMatch(/reinicias/)
    expect(SIN_LLAVERO).toMatch(/vuelves a entrar/)
  })
})
