// `faro comprobar --solo-config`: lo usa desplegar.sh con el código nuevo antes de ponerlo, mientras el Faro de antes
// sigue sirviendo. Dice si la configuración vale y nada más: no abre la base ni crea la carpeta de datos, así que el
// código nuevo no puede cambiar la base del que está en marcha.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
const raiz = mkdtempSync(join(tmpdir(), 'faro-solo-config-'))
afterAll(() => rmSync(raiz, { recursive: true, force: true }))

let veces = 0
function comprobar(env: Record<string, string>) {
  const datos = join(raiz, `datos-${++veces}`)
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', CLI, 'comprobar', '--solo-config'], {
    env: { PATH: process.env.PATH, FARO_DATOS: datos, ...env }, encoding: 'utf8', timeout: 30_000,
  })
  return { codigo: r.status, salida: `${r.stdout}${r.stderr}`, datos }
}

describe('faro comprobar --solo-config', () => {
  it('con una configuración que vale lo dice, sin crear la carpeta de datos ni la base', () => {
    const r = comprobar({ FARO_URL: 'https://faro.ejemplo.com', FARO_CORREO: 'consola' })
    expect(r.codigo, r.salida).toBe(0)
    expect(r.salida.trim()).toBe('La configuración vale.')
    expect(existsSync(r.datos)).toBe(false)
  })

  it('con una que no vale sale con 1 y dice por qué, igual que al arrancar', () => {
    const r = comprobar({ FARO_URL: 'https://faro.ejemplo.com', FARO_CORREO: 'SMTP' })
    expect(r.codigo).toBe(1)
    expect(r.salida).toMatch(/^La configuración no vale: FARO_CORREO tiene que ser «smtp» o «consola»/)
    expect(existsSync(r.datos)).toBe(false)
  })
})
