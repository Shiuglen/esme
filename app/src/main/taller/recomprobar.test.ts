import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { correrComprobacion, ordenParaRecomprobar, trasRecomprobar } from './recomprobar'
import { reciboDe, type Comprobacion } from './recibo'

// Cuando el recibo del motor no lo sabe (cortó la salida o tocó ficheros después), Esme vuelve a correr ella misma la
// misma comprobación en la copia y lee su código de salida. Solo la orden que el motor ya corrió en esta tarea, sin lo
// que la tapaba: nada que nadie haya visto pasar.
describe('qué orden se vuelve a correr', () => {
  const de = (comando: string, extra: Partial<Comprobacion> = {}): Comprobacion => ({ prueba: { comando, ok: null }, editoDespues: false, ...extra })

  it('la misma orden, sin lo que tapaba su final', () => {
    expect(ordenParaRecomprobar(de('npm test | tail -20'))).toBe('npm test')
    expect(ordenParaRecomprobar(de('npm test 2>&1 | tail -5'))).toBe('npm test')
    expect(ordenParaRecomprobar(de('npm test; echo "EXIT=$?"'))).toBe('npm test')
    expect(ordenParaRecomprobar(de('npm test || true'))).toBe('npm test')
    expect(ordenParaRecomprobar(de('python -m pytest -q | tail -15'))).toBe('python -m pytest -q')
  })

  it('conserva el cd de delante, que dice dónde corre, y nada más de lo de delante', () => {
    expect(ordenParaRecomprobar(de('cd app && npm test | tail'))).toBe('cd app && npm test')
    expect(ordenParaRecomprobar(de('npm install && npm test | tail'))).toBe('npm test')
  })

  it('el cd de delante se queda aunque haya otras órdenes en medio', () => {
    expect(ordenParaRecomprobar(de('cd app && npm install && npm test | tail'))).toBe('cd app && npm test')
    expect(ordenParaRecomprobar(de('cd app; cd web && npm test | tail'))).toBe('cd app && cd web && npm test')
  })

  it('si un cd de delante sale de la copia, no la corre: ni en tu disco ni en otro sitio de la copia', () => {
    for (const cd of ['cd /', 'cd /home/operador/proyecto', 'cd ~/proyecto', 'cd ..', 'cd app/../..', 'cd ../otra', 'cd C:\\proyecto', 'cd ".."', "cd '../x'"])
      expect(ordenParaRecomprobar(de(`${cd} && npm test | tail`)), cd).toBeNull()
  })

  it('también cuando tocó ficheros después de una comprobación que pasó', () => {
    expect(ordenParaRecomprobar({ prueba: { comando: 'npm test', ok: true }, editoDespues: true })).toBe('npm test')
  })

  it('no la repite si el recibo ya lo sabe', () => {
    expect(ordenParaRecomprobar({ prueba: { comando: 'npm test', ok: true }, editoDespues: false })).toBeNull()
    expect(ordenParaRecomprobar({ prueba: { comando: 'npm test', ok: false }, editoDespues: false })).toBeNull()
    expect(ordenParaRecomprobar({ editoDespues: false })).toBeNull()
  })

  it('no corre lo que no es una comprobación, ni lo que no se ve entero', () => {
    expect(ordenParaRecomprobar(de('cat package.json'))).toBeNull()
    expect(ordenParaRecomprobar(de('npm test -- --grep ' + 'x'.repeat(150) + '…'))).toBeNull()   // recortada al guardarla
  })

  it('no corre lo que no acaba solo, ni lo que mete otra orden dentro o escribe ficheros', () => {
    expect(ordenParaRecomprobar(de('npx vitest --watch | tail'))).toBeNull()
    expect(ordenParaRecomprobar(de('npm test -- $(cat lista) | tail'))).toBeNull()
    expect(ordenParaRecomprobar(de('npm test `cat x` | tail'))).toBeNull()
    expect(ordenParaRecomprobar(de('npm test > salida.txt; echo $?'))).toBeNull()
  })
})

describe('correr la comprobación', () => {
  const dir = mkdtempSync(join(tmpdir(), 'esme-recomprobar-'))
  const node = JSON.stringify(process.execPath)

  it('lee el código de salida: 0 pasa, otro falla', async () => {
    expect(await correrComprobacion(dir, `${node} -e "process.exit(0)"`, { env: process.env })).toMatchObject({ ok: true })
    expect(await correrComprobacion(dir, `${node} -e "process.exit(3)"`, { env: process.env })).toMatchObject({ ok: false, codigo: 3 })
  })

  it('corre en la copia', async () => {
    writeFileSync(join(dir, 'marca.txt'), 'aquí')
    expect(await correrComprobacion(dir, `${node} -e "process.exit(require('fs').existsSync('marca.txt') ? 0 : 1)"`, { env: process.env })).toMatchObject({ ok: true })
  })

  it('si no acaba a tiempo, la para y no dice que pasó ni que falló', async () => {
    const r = await correrComprobacion(dir, `${node} -e "setTimeout(() => {}, 20000)"`, { env: process.env, plazoMs: 300 })
    expect(r).toMatchObject({ ok: null, motivo: 'tiempo' })
  })

  it('lo que para, lo para entero: también lo que lanzó por debajo (no queda nada suelto escribiendo en la copia)', async () => {
    const tarde = join(dir, 'tarde.txt')
    // el `; true` deja al shell de padre: matar solo al shell dejaría vivo al hijo que escribe
    const r = await correrComprobacion(dir, `${node} -e "setTimeout(() => require('fs').writeFileSync('tarde.txt', 'x'), 600)"; true`, { env: process.env, plazoMs: 150 })
    expect(r).toMatchObject({ ok: null, motivo: 'tiempo' })
    await new Promise((listo) => setTimeout(listo, 1000))
    expect(existsSync(tarde)).toBe(false)
  })

  it('si la orden no puede correr aquí (no encuentra lo suyo), tampoco es un fallo del cambio', async () => {
    for (const dice of ['npm error enoent Could not read package.json', 'No test files found, exiting with code 1', "can't open file 'x.py'"])
      expect(await correrComprobacion(dir, `${node} -e "console.error(process.env.DICE); process.exit(1)"`, { env: { ...process.env, DICE: dice } }), dice).toMatchObject({ ok: null, motivo: 'no-corre' })
    // y un fallo de verdad sigue siendo un fallo
    expect(await correrComprobacion(dir, `${node} -e "console.error('1 failed, 3 passed'); process.exit(1)"`, { env: process.env })).toMatchObject({ ok: false, codigo: 1 })
  })

  it('si la orden no existe, no es un fallo del cambio', async () => {
    expect(await correrComprobacion(dir, 'esta-orden-no-existe-en-ningun-sitio --test', { env: process.env })).toMatchObject({ ok: null, motivo: 'no-corre' })
  })

  it('sin credenciales: el entorno pasa por la jaula', async () => {
    const env = { ...process.env, ANTHROPIC_API_KEY: 'sk-ant-de-mentira', MI_SERVICIO_TOKEN: 'x' }
    const r = await correrComprobacion(dir, `${node} -e "process.exit(process.env.ANTHROPIC_API_KEY || process.env.MI_SERVICIO_TOKEN ? 1 : 0)"`, { env })
    expect(r).toMatchObject({ ok: true })
  })

  it('sin modo vigía: CI=1, que vitest, jest y compañía leen para correr una vez y acabar', async () => {
    expect(await correrComprobacion(dir, `${node} -e "process.exit(process.env.CI === '1' ? 0 : 1)"`, { env: { ...process.env, CI: '' } })).toMatchObject({ ok: true })
  })
})

describe('el recibo con la comprobación de Esme', () => {
  const cambios = { ficheros: 1, lista: [{ ruta: 'src/a.ts' }] }

  it('pasó: verificado, y dice que lo corrió Esme', () => {
    const ev = trasRecomprobar({ prueba: { comando: 'npm test | tail', ok: null }, editoDespues: false }, 'npm test', { ok: true })
    expect(ev).toEqual({ prueba: { comando: 'npm test', ok: true, porEsme: true }, editoDespues: false })
    expect(reciboDe(ev, cambios)).toEqual({ estado: 'verificado', frase: 'Esme volvió a correr «npm test» en la copia al acabar: pasó.', prueba: 'npm test' })
  })

  it('falló: falla, con el código', () => {
    const ev = trasRecomprobar({ prueba: { comando: 'npm test', ok: true }, editoDespues: true }, 'npm test', { ok: false, codigo: 1 })
    expect(reciboDe(ev, cambios)).toEqual({ estado: 'falla', frase: 'Esme volvió a correr «npm test» en la copia al acabar: falló (código 1).', prueba: 'npm test' })
  })

  it('si Esme no pudo saberlo, el recibo se queda como estaba', () => {
    const antes: Comprobacion = { prueba: { comando: 'npm test | tail', ok: null }, editoDespues: false }
    expect(trasRecomprobar(antes, 'npm test', { ok: null, motivo: 'tiempo' })).toBe(antes)
  })
})
