import { describe, expect, it } from 'vitest'
import { SIN_COMPROBAR, comprobacionDe, leerSalida, pasoComprobacion, reciboDe, type Comprobacion } from './recibo'
import type { EventoMotor } from '../motores/sesion-acp'

// Como los manda un motor ACP: una noticia al empezar (con la orden) y otra al acabar (solo el estado).
const empieza = (orden: string, id: string): EventoMotor => ({ tipo: 'herramienta', id, clase: 'execute', titulo: orden, detalle: orden.slice(0, 160), orden, estado: 'in_progress' })
const acaba = (id: string, estado = 'completed', salida?: string): EventoMotor => ({ tipo: 'herramienta', id, clase: 'execute', estado, ...(salida ? { detalle: salida } : {}) })
let cuenta = 0
const ej = (orden: string, estado = 'completed', salida?: string): EventoMotor[] => { const id = `e${++cuenta}`; return [empieza(orden, id), acaba(id, estado, salida)] }
const edita = (ruta = 'a.ts', estado = 'completed'): EventoMotor => ({ tipo: 'herramienta', id: `ed-${ruta}-${++cuenta}`, clase: 'edit', rutas: [ruta], estado })
const n = (ficheros: number) => ({ ficheros, lista: Array.from({ length: ficheros }, (_, i) => ({ ruta: `src/f${i}.ts` })) })
const sigue = (eventos: (EventoMotor | EventoMotor[])[], desde: Comprobacion = SIN_COMPROBAR) => eventos.flat().reduce(pasoComprobacion, desde)

describe('el recibo de una tarea: lo que la consola demuestra, no lo que el agente dice', () => {
  it('verificado: su última comprobación pasó y no tocó nada después', () => {
    const ev = sigue([edita(), ej('npm test', 'failed'), edita(), ej('npm test'), ej('git diff')])
    expect(reciboDe(ev, n(2))).toEqual({ estado: 'verificado', frase: 'Su última comprobación pasó: «npm test».', prueba: 'npm test' })
  })

  it('falla: manda la última, aunque antes pasara otra', () => {
    const ev = sigue([ej('pytest -q'), ej('pytest -q', 'failed')])
    expect(reciboDe(ev, n(1))).toMatchObject({ estado: 'falla', frase: 'Su última comprobación falló: «pytest -q».' })
  })

  it('sin pruebas: cambió ficheros y nadie comprobó que funcionen', () => {
    expect(reciboDe(sigue([edita(), ej('ls -la')]), n(3))).toMatchObject({ estado: 'sin-pruebas', frase: 'Cambió 3 ficheros y no corrió ninguna comprobación: nadie ha visto que funcione.' })
    expect(reciboDe(sigue([edita()]), n(1)).frase).toBe('Cambió 1 fichero y no corrió ninguna comprobación: nadie ha visto que funcione.')
  })

  it('caducado: tocó ficheros después de su última comprobación, y volver a correrla lo arregla', () => {
    const ev = sigue([ej('vitest run'), edita('b.ts')])
    expect(reciboDe(ev, n(1))).toMatchObject({ estado: 'sin-pruebas', frase: 'Tocó ficheros después de su última comprobación («vitest run»): lo último no está comprobado.' })
    expect(reciboDe(sigue([ej('vitest run')], ev), n(1)).estado).toBe('verificado')
  })

  it('un escrito no pide pruebas, y sin cambios no hay nada que comprobar', () => {
    expect(reciboDe(SIN_COMPROBAR, { ficheros: 2, lista: [{ ruta: 'carta.md' }, { ruta: 'notas/plan.txt' }] }).estado).toBe('texto')
    expect(reciboDe(SIN_COMPROBAR, { ficheros: 2, lista: [{ ruta: 'carta.md' }, { ruta: 'src/a.ts' }] }).estado).toBe('sin-pruebas')
    expect(reciboDe(SIN_COMPROBAR, null).estado).toBe('sin-cambios')
    expect(reciboDe(SIN_COMPROBAR, { ficheros: 0 }).estado).toBe('sin-cambios')
  })

  it('una edición que falló o una herramienta a medias no cambian la evidencia', () => {
    const ev = sigue([ej('npm test')])
    expect(pasoComprobacion(ev, edita('a.ts', 'failed'))).toBe(ev)
    expect(pasoComprobacion(ev, { tipo: 'texto', texto: 'todo pasa, lo juro' })).toBe(ev)
  })

  it('la orden larga se guarda recortada', () => {
    const larga = `npm test -- ${'x'.repeat(400)}`
    expect(sigue([ej(larga)]).prueba!.comando.length).toBe(160)
  })
})

describe('leer no es probar: cuenta la orden que lanza un corredor, no la que lo nombra', () => {
  it.each(['cat src/login.test.ts', 'grep -rn "vitest" .', 'ls tests/', 'git commit -m "arregla las pruebas: npm test pasa"', 'echo "npm test"',
    'rm -rf test-results', 'mkdir -p spec', 'sed -n 1,40p jest.config.js', 'npm install', 'node servidor.js', 'make install', 'cmake ..'])('«%s» no es una comprobación', (orden) => {
    expect(comprobacionDe(orden)).toBeNull()
    expect(reciboDe(sigue([edita(), ej(orden)]), n(1)).estado).toBe('sin-pruebas')
  })

  it.each(['npm test', 'npm run test:unit', 'pnpm typecheck', 'yarn lint', 'bun run build', 'npx vitest run src/a.test.ts', './node_modules/.bin/vitest run',
    'env -u CLAUDECODE ./node_modules/.bin/vitest run', 'python3 -m pytest -q', 'uv run pytest', 'uvx -q pytest', 'cargo test', 'go test ./...', 'go vet ./...',
    'make check', 'make', 'make -j4 2>&1', 'node --test', 'npx tsc --noEmit', 'dotnet test', './gradlew test', 'CI=1 npm test', 'cd app && npm test', 'npm install && npm test'])('«%s» sí lo es, y su final vale', (orden) => {
    expect(comprobacionDe(orden)).toEqual({ fiable: true })
  })

  it('`make` a secas tras una tubería es una comprobación, pero su final no vale: se lee la salida', () => {
    // Opus en el banco: `make 2>&1 | tail -5`; la tubería tapa el código de salida de make
    expect(comprobacionDe('make 2>&1 | tail -5')).toEqual({ fiable: false })
    const ev = sigue([edita(), ej('make 2>&1 | tail -5', 'completed', 'Ran 7 tests in 0.002s\n\nOK')])
    expect(ev.prueba).toEqual({ comando: 'make 2>&1 | tail -5', ok: true })
  })

  it('el final de una orden que no comprueba no se lee como si fuera una orden', () => {
    // la salida de `cat package.json` nombra vitest: con el final leído como orden, esto daba «verificado»
    const ev = sigue([edita(), ej('cat package.json', 'completed', '{ "scripts": { "test": "vitest run" } }\n12 passed')])
    expect(ev.prueba).toBeUndefined()
    // y un final suelto, sin primera noticia y sin título, tampoco: solo trae la salida
    expect(pasoComprobacion(SIN_COMPROBAR, acaba('desconocido', 'completed', 'npm test\n3 passed')).prueba).toBeUndefined()
  })

  it('un motor que solo avisa al acabar: la orden viene en esa única noticia', () => {
    const ev = pasoComprobacion(SIN_COMPROBAR, { tipo: 'herramienta', id: 'u', clase: 'execute', titulo: 'pytest -q', detalle: 'pytest -q', estado: 'failed' })
    expect(ev.prueba).toEqual({ comando: 'pytest -q', ok: false })
  })

  it('el título de Claude Code («Bash: …») vale como orden si no llega entera', () => {
    const ev = sigue([{ tipo: 'herramienta', id: 't1', nombre: 'Bash', clase: 'execute', titulo: 'Bash: npm test', estado: 'in_progress' }, acaba('t1')])
    expect(ev.prueba).toEqual({ comando: 'npm test', ok: true })
  })
})

describe('la salida cortada: el final de la orden no dice cómo acabaron las pruebas', () => {
  it.each(['npm test 2>&1 | tail -20', 'npm test; echo listo', 'npm test || true', 'npm test\necho hecho', 'cd app && npx vitest run | head -50'])('«%s» no es fiable', (orden) => {
    expect(comprobacionDe(orden)).toEqual({ fiable: false })
  })

  it('con pipefail la tubería no tapa nada, y un && detrás tampoco', () => {
    expect(comprobacionDe('set -o pipefail; npm test | tail -5')).toEqual({ fiable: true })
    expect(comprobacionDe('set -euo pipefail\nnpm test | tail -5')).toEqual({ fiable: true })
    expect(comprobacionDe('npm test && echo bien')).toEqual({ fiable: true })
  })

  it('acabó bien pero cortada: manda lo que cuenta la salida', () => {
    const falla = sigue([edita(), ej('npm test 2>&1 | tail -20', 'completed', ' Test Files  1 failed | 3 passed (4)\n      Tests  2 failed | 31 passed (33)')])
    expect(reciboDe(falla, n(1)).estado).toBe('falla')
    const pasa = sigue([edita(), ej('npm test 2>&1 | tail -20', 'completed', ' Test Files  4 passed (4)\n      Tests  33 passed (33)')])
    expect(reciboDe(pasa, n(1)).estado).toBe('verificado')
  })

  it('y si la salida tampoco lo dice, no se sabe: nunca «verificado»', () => {
    const ev = sigue([edita(), ej('npm test | tail -3', 'completed', 'Done in 4.2s')])
    expect(ev.prueba).toEqual({ comando: 'npm test | tail -3', ok: null })
    expect(reciboDe(ev, n(1))).toMatchObject({ estado: 'sin-pruebas', frase: 'Corrió «npm test | tail -3» pero cortó su salida: no se sabe si pasó.' })
    // un motor ACP no manda la salida: el final repite la orden, y eso no es salida
    const acp = sigue([empieza('npm test | tail -3', 'z'), { tipo: 'herramienta', id: 'z', clase: 'execute', detalle: 'npm test | tail -3', estado: 'completed' }])
    expect(acp.prueba!.ok).toBeNull()
  })

  it('con el final fiable manda el final: una prueba que se llama «FAIL» no tumba el recibo', () => {
    const ev = sigue([ej('npm test', 'completed', '✓ should FAIL gracefully\n 1 passed')])
    expect(ev.prueba!.ok).toBe(true)
    expect(sigue([ej('npm test', 'failed', '5 passed')]).prueba!.ok).toBe(false)
  })

  it('lo que hacen los agentes para ver el código sin que la orden falle: `; echo "EXIT=$?"` al final lo dice', () => {
    expect(comprobacionDe('npm test 2>&1; echo "EXIT=$?"')).toEqual({ fiable: false, eco: true })
    expect(comprobacionDe('npm test | tail -5; echo $?')).toEqual({ fiable: false })   // el $? es el de tail
    expect(comprobacionDe('npm test; echo "EXIT=$?"; git status')).toEqual({ fiable: false })   // la última línea ya no es el eco
    expect(comprobacionDe('npm test; echo listo')).toEqual({ fiable: false })
    // medido en el banco de la escalera: Haiku lo corrió así y la salida acababa en «EXIT=0»
    const pasa = sigue([edita(), ej('npm test 2>&1; echo "EXIT=$?"', 'completed', 'ℹ pass 6\nℹ fail 0\nEXIT=0')])
    expect(reciboDe(pasa, n(1)).estado).toBe('verificado')
    const falla = sigue([edita(), ej('npm test 2>&1; echo "EXIT=$?"', 'completed', 'algo raro\nEXIT=1')])
    expect(reciboDe(falla, n(1)).estado).toBe('falla')
    // sin número al final, se lee la salida como siempre
    expect(sigue([ej('npm test; echo "EXIT=$?"', 'completed', 'Done')]).prueba!.ok).toBeNull()
  })

  it('el resumen de node --test y de unittest se lee aunque la salida esté cortada', () => {
    expect(leerSalida('ℹ tests 6\nℹ suites 0\nℹ pass 6\nℹ fail 0\nℹ cancelled 0')).toBe(true)
    expect(leerSalida('ℹ tests 6\nℹ pass 4\nℹ fail 2')).toBe(false)
    expect(leerSalida('# tests 3\n# pass 2\n# fail 1')).toBe(false)
    expect(leerSalida('.........\n----------------------------------------------------------------------\nRan 9 tests in 0.002s\n\nOK')).toBe(true)
  })

  it('leerSalida: fallos, aciertos y silencio', () => {
    expect(leerSalida('=== 2 failed, 8 passed in 1.2s ===')).toBe(false)
    expect(leerSalida('src/a.ts(3,1): error TS2304: Cannot find name')).toBe(false)
    expect(leerSalida('0 failed, 8 passed')).toBe(true)
    expect(leerSalida('test result: ok. 12 passed; 0 failed')).toBe(true)
    expect(leerSalida('compilando…')).toBeNull()
    expect(leerSalida(undefined)).toBeNull()
  })
})
