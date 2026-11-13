import { describe, expect, it, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'

const spawnMock = vi.fn()
vi.mock('node:child_process', () => ({ spawn: (...a: unknown[]) => spawnMock(...a) }))

import { BrainProcess } from './brain-process'

function fakeChild() {
  const c: any = new EventEmitter()
  c.stdout = new PassThrough(); c.stderr = new PassThrough()
  c.exitCode = null; c.signalCode = null
  c.kill = vi.fn()
  return c
}

describe('BrainProcess', () => {
  beforeEach(() => { spawnMock.mockReset(); vi.useRealTimers() })

  it('pasa DAIMON_PARENT_PID al hijo conservando el entorno', () => {
    const c = fakeChild(); spawnMock.mockReturnValue(c)
    new BrainProcess({ python: 'py', extraPython: null }, '/h', () => {}).start().catch(() => {})
    const opts = spawnMock.mock.calls[0][2]
    expect(opts.env.DAIMON_PARENT_PID).toBe(String(process.pid))
    expect(opts.env.PATH).toBe(process.env.PATH)
  })

  it('el cerebro habla UTF-8 por sus tuberías aunque el sistema no (Windows usa cp1252)', () => {
    const c = fakeChild(); spawnMock.mockReturnValue(c)
    new BrainProcess({ python: 'py', extraPython: null }, '/h', () => {}).start().catch(() => {})
    const opts = spawnMock.mock.calls[0][2]
    expect(opts.env.PYTHONUTF8).toBe('1')
    expect(opts.env.PYTHONIOENCODING).toBe('utf-8')
  })

  it('lanza el Python que le digan con el envoltorio limpio y la mente como argumento', () => {
    const c = fakeChild(); spawnMock.mockReturnValue(c)
    new BrainProcess({ python: '/r/cerebro/python/bin/python3', extraPython: null }, '/datos/mente', () => {}).start().catch(() => {})
    const [cmd, args, opts] = spawnMock.mock.calls[0]
    expect(cmd).toBe('/r/cerebro/python/bin/python3')
    expect(args[0]).toBe('-c')
    expect(args[1]).toContain('closerange')
    expect(args[1]).toContain('daimon.cli')
    expect(args.slice(2)).toEqual(['/datos/mente'])
    expect(opts.env.PYTHONPATH).toBeUndefined()
  })

  it('instalada, sus paquetes van por PYTHONPATH y no mira los del usuario', () => {
    const c = fakeChild(); spawnMock.mockReturnValue(c)
    new BrainProcess({ python: 'py', extraPython: '/r/cerebro/paquetes' }, '/h', () => {}).start().catch(() => {})
    const opts = spawnMock.mock.calls[0][2]
    expect(opts.env.PYTHONPATH).toBe('/r/cerebro/paquetes')
    expect(opts.env.PYTHONNOUSERSITE).toBe('1')
  })

  it('con puerto y token fijos, el cerebro los recibe (así tus otras IAs lo encuentran siempre en el mismo sitio)', () => {
    const c = fakeChild(); spawnMock.mockReturnValue(c)
    new BrainProcess({ python: 'py', extraPython: null, puerto: 47321, token: 'tok' }, '/h', () => {}).start().catch(() => {})
    expect(spawnMock.mock.calls[0][1].slice(2)).toEqual(['/h', '47321', 'tok'])
  })

  it('si el puerto fijo está ocupado (muere enseguida), reintenta con uno libre', () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const a = fakeChild(), b = fakeChild(); spawnMock.mockReturnValueOnce(a).mockReturnValueOnce(b)
    new BrainProcess({ python: 'py', extraPython: null, puerto: 47321, token: 'tok' }, '/h', () => {}).start().catch(() => {})
    a.emit('exit', 1)
    vi.advanceTimersByTime(2500)
    expect(spawnMock.mock.calls[1][1].slice(2)).toEqual(['/h', '0', 'tok'])
  })

  it('con código 3 no reintenta y deja info=null', () => {
    vi.useFakeTimers()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const c = fakeChild(); spawnMock.mockReturnValue(c)
    const b = new BrainProcess({ python: 'py', extraPython: null }, '/h', () => {})
    b.start().catch(() => {})
    c.emit('exit', 3)
    vi.advanceTimersByTime(10_000)
    expect(spawnMock).toHaveBeenCalledTimes(1)
    expect(b.info).toBeNull()
    expect(err).toHaveBeenCalledWith('[cerebro] otra instancia usa esta mente')
  })

  it('stop envía SIGTERM y SIGKILL a los 5 s si sigue vivo', () => {
    vi.useFakeTimers()
    const c = fakeChild(); spawnMock.mockReturnValue(c)
    const b = new BrainProcess({ python: 'py', extraPython: null }, '/h', () => {})
    b.start().catch(() => {})
    b.stop()
    expect(c.kill).toHaveBeenCalledWith('SIGTERM')
    vi.advanceTimersByTime(5000)
    expect(c.kill).toHaveBeenCalledWith('SIGKILL')
  })

  // 7-nov-2026: sin el Python del cerebro (una instalación rota, un antivirus que lo borró), spawn emitía 'error' sin nadie
  // que lo oyera. Electron lo convertía en el diálogo modal «A JavaScript error occurred in the main process» y la app
  // entera se quedaba congelada detrás. Lo encontró la prueba de humo, no una persona.
  describe('si el Python del cerebro no se puede lanzar', () => {
    const sinPython = () => Object.assign(new Error('spawn /r/cerebro/python/bin/python3 ENOENT'), { code: 'ENOENT' })

    it('el error de spawn se atiende: start() rechaza con un motivo claro y no hay excepción sin atender', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const c = fakeChild(); spawnMock.mockReturnValue(c)   // pid undefined: nunca llegó a nacer
      const b = new BrainProcess({ python: '/r/cerebro/python/bin/python3', extraPython: null }, '/h', () => {})
      const arranque = b.start()
      // un EventEmitter sin oyente de 'error' lanza: si nadie lo atiende, esto revienta aquí
      expect(() => c.emit('error', sinPython())).not.toThrow()
      await expect(arranque).rejects.toThrow(/no se pudo arrancar la memoria.*ENOENT/)
      expect(b.estado).toBe('apagado')
      expect(b.info).toBeNull()
    })

    it('no reintenta en bucle: un Python que no existe no va a aparecer a los 2 s', () => {
      vi.useFakeTimers()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const c = fakeChild(); spawnMock.mockReturnValue(c)
      new BrainProcess({ python: 'py', extraPython: null }, '/h', () => {}).start().catch(() => {})
      c.emit('error', sinPython())
      c.emit('exit', -2)   // Node puede emitir 'exit' después del 'error' de spawn
      vi.advanceTimersByTime(60_000)
      expect(spawnMock).toHaveBeenCalledTimes(1)
    })

    it('un error de un proceso que sí nació (p. ej. al matarlo) no cuenta como «no arrancó»: si muere, se relanza', () => {
      vi.useFakeTimers()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const a = fakeChild(), b = fakeChild(); a.pid = 4242
      spawnMock.mockReturnValueOnce(a).mockReturnValueOnce(b)
      new BrainProcess({ python: 'py', extraPython: null }, '/h', () => {}).start().catch(() => {})
      a.emit('error', Object.assign(new Error('kill EPERM'), { code: 'EPERM' }))
      a.emit('exit', 1)
      vi.advanceTimersByTime(2500)
      expect(spawnMock).toHaveBeenCalledTimes(2)
    })
  })

  // 7-nov-2026: la primera vez, `daimon serve` contaba la descarga de la Lente por la salida estándar antes de su anuncio.
  // La app tomaba la primera línea por el anuncio, fallaba al leerla y ya no escuchaba más: todo probador nuevo se
  // quedaba sin mente. Y si el cerebro moría al arrancar, se relanzaba cada 2 s para siempre (y cada vez volvía a
  // intentar bajar 316 MB), con un start() que no terminaba nunca.
  describe('el primer arranque y los arranques que fallan', () => {
    const anuncio = JSON.stringify({ port: 47321, token: 'tok' })
    const nuevo = (onChange: (i: unknown) => void = () => {}) => new BrainProcess({ python: 'py', extraPython: null }, '/h', onChange)

    it('lee el anuncio aunque antes lleguen otras líneas por la salida estándar', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const c = fakeChild(); spawnMock.mockReturnValue(c)
      const b = nuevo()
      const arranque = b.start()
      c.stdout.write('La Lente «embeddinggemma-300m» no está todavía…\n')
      c.stdout.write(`${anuncio}\n`)
      await expect(arranque).resolves.toEqual({ url: 'http://127.0.0.1:47321', token: 'tok' })
      expect(b.estado).toBe('viva')
    })

    it('un JSON que no es un anuncio (sin puerto o sin token) no cuenta como anuncio', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const c = fakeChild(); spawnMock.mockReturnValue(c)
      const b = nuevo()
      const arranque = b.start()
      c.stdout.write('{"hola": 1}\n{"port": "x", "token": "t"}\n{"port": 0, "token": "t"}\n')
      c.stdout.write(`${anuncio}\n`)
      await expect(arranque).resolves.toMatchObject({ url: 'http://127.0.0.1:47321' })
    })

    it('lo que el cerebro cuenta de sí mismo ([estado] por la salida de errores) llega como aviso', async () => {
      vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
      const c = fakeChild(); spawnMock.mockReturnValue(c)
      const cambios: unknown[] = []
      const b = nuevo((i) => cambios.push(i))
      b.start().catch(() => {})
      c.stderr.write('[estado] Bajando la Lente: 120 MB de unos 316\n')
      await new Promise((r) => setImmediate(r))
      expect(b.aviso).toBe('Bajando la Lente: 120 MB de unos 316')
      expect(cambios.length).toBeGreaterThan(0)
      c.stdout.write(`${anuncio}\n`)
      await new Promise((r) => setImmediate(r))
      expect(b.aviso).toBeNull()   // ya despertó: el aviso de la descarga no vale
    })

    it('si se cierra antes de anunciar, start() rechaza con el motivo (no se queda colgada)', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const c = fakeChild(); spawnMock.mockReturnValue(c)
      const b = nuevo()
      const arranque = b.start()
      c.emit('exit', 1, null)
      await expect(arranque).rejects.toThrow(/se cerró al arrancar \(código 1\)/)
      expect(b.motivo).toMatch(/se cerró al arrancar/)
      b.stop()
    })

    it('sin poder bajar la Lente (código 4), el motivo es lo que contó el cerebro', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
      const c = fakeChild(); spawnMock.mockReturnValue(c)
      const b = nuevo()
      const arranque = b.start()
      c.stderr.write('[estado] No pude bajar la Lente «embeddinggemma-300m»: 403 Forbidden.\n')
      await new Promise((r) => setImmediate(r))
      c.emit('exit', 4, null)
      await expect(arranque).rejects.toThrow(/403 Forbidden/)
      expect(b.motivo).toMatch(/No pude bajar la Lente/)
      b.stop()
    })

    it('si muere al arrancar, la espera crece (2, 4, 8 s…) en vez de reintentar cada 2 s para siempre', () => {
      vi.useFakeTimers()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const hijos = Array.from({ length: 4 }, fakeChild)
      hijos.forEach((h) => spawnMock.mockReturnValueOnce(h))
      nuevo().start().catch(() => {})
      hijos[0].emit('exit', 1, null)
      vi.advanceTimersByTime(1999); expect(spawnMock).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(1); expect(spawnMock).toHaveBeenCalledTimes(2)
      hijos[1].emit('exit', 1, null)
      vi.advanceTimersByTime(3999); expect(spawnMock).toHaveBeenCalledTimes(2)
      vi.advanceTimersByTime(1); expect(spawnMock).toHaveBeenCalledTimes(3)
      hijos[2].emit('exit', 1, null)
      vi.advanceTimersByTime(7999); expect(spawnMock).toHaveBeenCalledTimes(3)
      vi.advanceTimersByTime(1); expect(spawnMock).toHaveBeenCalledTimes(4)
    })

    it('la espera no pasa de 5 minutos', () => {
      vi.useFakeTimers()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const hijos = Array.from({ length: 12 }, fakeChild)
      hijos.forEach((h) => spawnMock.mockReturnValueOnce(h))
      nuevo().start().catch(() => {})
      for (let i = 0; i < 10; i++) { hijos[i].emit('exit', 1, null); vi.advanceTimersByTime(5 * 60_000) }
      expect(spawnMock).toHaveBeenCalledTimes(11)
      hijos[10].emit('exit', 1, null)
      vi.advanceTimersByTime(5 * 60_000 - 1); expect(spawnMock).toHaveBeenCalledTimes(11)
      vi.advanceTimersByTime(1); expect(spawnMock).toHaveBeenCalledTimes(12)
    })

    it('tras una vida larga, la espera vuelve a empezar por 2 s', async () => {
      vi.useFakeTimers()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const hijos = Array.from({ length: 4 }, fakeChild)
      hijos.forEach((h) => spawnMock.mockReturnValueOnce(h))
      nuevo().start().catch(() => {})
      hijos[0].emit('exit', 1, null); vi.advanceTimersByTime(2000)
      hijos[1].emit('exit', 1, null); vi.advanceTimersByTime(4000)
      hijos[2].stdout.write(`${anuncio}\n`)
      await vi.advanceTimersByTimeAsync(10 * 60_000)        // vivió diez minutos
      hijos[2].emit('exit', 1, null)
      vi.advanceTimersByTime(1999); expect(spawnMock).toHaveBeenCalledTimes(3)
      vi.advanceTimersByTime(1); expect(spawnMock).toHaveBeenCalledTimes(4)
    })

    it('stop() cancela el reintento que estuviera esperando', () => {
      vi.useFakeTimers()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const c = fakeChild(); spawnMock.mockReturnValue(c)
      const b = nuevo()
      b.start().catch(() => {})
      c.emit('exit', 1, null)
      b.stop()
      vi.advanceTimersByTime(10 * 60_000)
      expect(spawnMock).toHaveBeenCalledTimes(1)
    })

    it('120 s de silencio antes de anunciar rechazan start(); las señales de vida (la descarga) lo alargan', async () => {
      vi.useFakeTimers()
      vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
      const c = fakeChild(); spawnMock.mockReturnValue(c)
      let rechazo: Error | null = null
      nuevo().start().catch((e) => { rechazo = e })
      for (let i = 0; i < 4; i++) {         // cuatro minutos bajando, con señales cada minuto
        vi.advanceTimersByTime(60_000)
        c.stderr.write('[estado] Bajando la Lente: 100 MB de unos 316\n')
        await vi.advanceTimersByTimeAsync(0)
      }
      expect(rechazo).toBeNull()
      await vi.advanceTimersByTimeAsync(120_000)
      expect(String(rechazo)).toMatch(/120 s sin decir nada/)
    })
  })

  // El informe de fallos (main/fallos): una caída de verdad se cuenta, con lo último que dijo la memoria por su stderr.
  describe('el informe de fallos se entera de las caídas de verdad', () => {
    const conOyente = () => {
      const c = fakeChild(); spawnMock.mockReturnValue(c)
      const b = new BrainProcess({ python: 'py', extraPython: null }, '/h', () => {})
      const caidas: unknown[] = []
      b.alCaer = (x) => caidas.push(x)
      b.start().catch(() => {})
      return { c, b, caidas }
    }
    beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(process.stderr, 'write').mockImplementation(() => true) })

    it('sale con error: código, motivo y la cola del stderr', async () => {
      const { c, b, caidas } = conOyente()
      c.stderr.write('Traceback (most recent call last):\nModuleNotFoundError: No module named \'x\'\n')
      await vi.advanceTimersByTimeAsync(0)
      c.emit('exit', 1, null)
      expect(caidas).toHaveLength(1)
      expect(caidas[0]).toMatchObject({ codigo: 1, senal: null, motivo: expect.stringMatching(/código 1/) })
      expect((caidas[0] as { cola: string[] }).cola).toContain("ModuleNotFoundError: No module named 'x'")
      b.stop()
    })

    it('por una señal (un fallo nativo, el sistema sin memoria), también', () => {
      const { c, b, caidas } = conOyente()
      c.emit('exit', null, 'SIGSEGV')
      expect(caidas).toMatchObject([{ senal: 'SIGSEGV' }])
      b.stop()
    })

    it('no cuenta: pararla nosotros, otra Esme abierta, sin Lente, ni salir con 0', () => {
      for (const [codigo, senal, parar] of [[null, 'SIGTERM', true], [3, null, false], [4, null, false], [0, null, false]] as const) {
        const { c, b, caidas } = conOyente()
        if (parar) b.stop()
        c.emit('exit', codigo, senal)
        expect(caidas).toEqual([])
        b.stop()
      }
    })

    it('un Python que no se puede lanzar sí cuenta', () => {
      const { c, caidas } = conOyente()
      c.emit('error', Object.assign(new Error('spawn py ENOENT'), { code: 'ENOENT' }))
      expect(caidas).toMatchObject([{ codigo: null, motivo: expect.stringMatching(/no se pudo arrancar la memoria/) }])
    })

    it('si quien escucha lanza, la memoria se relanza igual', () => {
      const { c, b } = conOyente()
      b.alCaer = () => { throw new Error('oyente roto') }
      expect(() => c.emit('exit', 1, null)).not.toThrow()
      vi.advanceTimersByTime(10_000)
      expect(spawnMock).toHaveBeenCalledTimes(2)
      b.stop()
    })
  })
})
