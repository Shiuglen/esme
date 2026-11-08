// La copia de cada noche (desplegar/copia-noche.sh), noche a noche, con un reloj fingido:
// - un instalador que se corta a media copia (el disco lleno, un apagado) no se queda así para siempre: no toma su
//   nombre hasta que está entero y comprobado contra él (es su sha512), y los que ya están se miran;
// - una copia que falla no cuenta como copia: no ocupa el sitio de una diaria ni se queda como la de su semana (dejaría
//   fuera a las buenas), y se borra pasado un día.
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { URL_FARO } from './ayuda.ts'

const SCRIPT = fileURLToPath(new URL('../desplegar/copia-noche.sh', import.meta.url))
const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
const DATE = ['/usr/bin/date', '/bin/date'].find((p) => existsSync(p))!

const carpetas: string[] = []
afterAll(() => { for (const d of carpetas) rmSync(d, { recursive: true, force: true }) })

const sha512 = (b: Buffer) => createHash('sha512').update(b).digest('hex')

/** Un servidor de mentira: la carpeta de datos, la de copias y dos órdenes fingidas. `date` da la hora de la noche que
 * toca (solo cuando se le pide el nombre de la copia; para lo demás es el de verdad) y `esme-faro copia` hace lo que la
 * de verdad: crea la carpeta y, si sale bien, deja copia.json al final. Con FARO_FALLA falla después de crear la carpeta
 * (vacia: un error de E/S; sin-json: la base no pasó la prueba). */
function servidor() {
  const dir = mkdtempSync(join(tmpdir(), 'faro-noche-'))
  carpetas.push(dir)
  for (const d of ['bin', 'datos/ficheros', 'copias']) mkdirSync(join(dir, d), { recursive: true })
  writeFileSync(join(dir, 'bin', 'date'), `#!/bin/bash\nif [ "$#" = 1 ] && [ "$1" = '+%Y-%m-%d-%H%M%S' ]; then echo "$NOCHE"; else exec ${DATE} "$@"; fi\n`, { mode: 0o755 })
  writeFileSync(join(dir, 'bin', 'esme-faro'), [
    '#!/bin/bash',
    '[ "$1" = copia ] && [ "$2" = --a ] && [ "$4" = --sin-ficheros ] || exit 2',
    'mkdir -p -m 700 "$3"',
    'case "${FARO_FALLA:-}" in',
    '  vacia) echo "La copia no se hizo: disk I/O error" >&2; exit 1 ;;',
    '  sin-json) echo base > "$3/faro.db"; echo s > "$3/secreto"; echo "La copia no se hizo: La copia no está entera" >&2; exit 1 ;;',
    'esac',
    'echo base > "$3/faro.db"; echo s > "$3/secreto"; echo \'{"usuarios":1}\' > "$3/copia.json"',
    '',
  ].join('\n'), { mode: 0o755 })
  const datos = join(dir, 'datos'), copias = join(dir, 'copias')
  return {
    dir, datos, copias,
    /** Una noche: el script de verdad con la fecha `noche` (AAAA-MM-DD-HHMMSS). Con `limiteKb`, nada de lo que
     * escriba puede pasar de ese tamaño (como con el disco lleno: cp se corta a media copia). */
    noche(noche: string, o: { falla?: 'vacia' | 'sin-json'; limiteKb?: number; faro?: string; env?: Record<string, string> } = {}) {
      const r = spawnSync('/bin/bash', ['-c', `${o.limiteKb ? `ulimit -f ${o.limiteKb}; ` : ''}exec /bin/bash "$0"`, SCRIPT], {
        env: {
          PATH: `${join(dir, 'bin')}:/usr/bin:/bin`, NOCHE: noche, ESME_COPIAS: copias, FARO_DATOS: datos,
          ESME_FARO: o.faro ?? join(dir, 'bin', 'esme-faro'), ...(o.falla ? { FARO_FALLA: o.falla } : {}), ...o.env,
        },
        encoding: 'utf8', timeout: 60_000,
      })
      return { codigo: r.status, salida: `${r.stdout}${r.stderr}` }
    },
    /** Un instalador guardado como lo guarda el Faro: con su sha512 por nombre. */
    instalador(bytes: number) {
      const contenido = randomBytes(bytes)
      const nombre = sha512(contenido)
      writeFileSync(join(datos, 'ficheros', nombre), contenido, { mode: 0o600 })
      return { nombre, contenido }
    },
    diarias: () => readdirSync(join(copias, 'diarias')).sort(),
  }
}

/** Las noches de `desde` a `hasta` (incluidas), a las 03:30. */
function noches(desde: string, hasta: string): string[] {
  const r: string[] = []
  for (let t = Date.parse(`${desde}T03:30:00Z`); t <= Date.parse(`${hasta}T03:30:00Z`); t += 86_400_000) r.push(`${new Date(t).toISOString().slice(0, 10)}-033000`)
  return r
}

describe('los instaladores de la copia de cada noche', () => {
  it('uno que se corta a media copia no se queda a medias: la noche falla y la siguiente lo copia entero', () => {
    const s = servidor()
    const { nombre, contenido } = s.instalador(3 << 20)
    const enCopia = join(s.copias, 'ficheros', nombre)

    const primera = s.noche('2026-11-05-033000', { limiteKb: 1024 })
    expect(primera.codigo, primera.salida).not.toBe(0)
    // Con el nombre bueno no queda nada a medias, ni temporales.
    if (existsSync(enCopia)) expect(sha512(readFileSync(enCopia))).toBe(nombre)
    expect(readdirSync(join(s.copias, 'ficheros'))).not.toContainEqual(expect.stringMatching(/parcial/))

    for (const n of ['2026-11-06-033000', '2026-11-07-033000']) {
      const r = s.noche(n)
      expect(r.codigo, r.salida).toBe(0)
      expect(statSync(enCopia).size).toBe(contenido.length)
      expect(sha512(readFileSync(enCopia))).toBe(nombre)
    }
    expect(readdirSync(join(s.copias, 'ficheros'))).toEqual([nombre])
    // Y si algún día la copia deja de tener su tamaño (alguien la corta), la noche siguiente la vuelve a copiar.
    writeFileSync(enCopia, contenido.subarray(0, 1000))
    expect(s.noche('2026-11-08-033000').codigo).toBe(0)
    expect(readFileSync(enCopia).equals(contenido)).toBe(true)
  })

  it('los que dejó a medias una copia de antes se vuelven a copiar: los cortados, y los del tamaño bueno pero sin sus bytes', () => {
    const s = servidor()
    const cortado = s.instalador(3 << 20), aCeros = s.instalador(2 << 20), bueno = s.instalador(1 << 20)
    writeFileSync(join(s.datos, 'ficheros', 'notas.txt'), 'no es un instalador')
    mkdirSync(join(s.copias, 'ficheros'), { recursive: true })
    // Lo que deja un cp cortado (el disco lleno) y un corte de luz sin fsync (el tamaño bueno, los bytes a cero).
    writeFileSync(join(s.copias, 'ficheros', cortado.nombre), cortado.contenido.subarray(0, 1 << 20))
    writeFileSync(join(s.copias, 'ficheros', aCeros.nombre), Buffer.alloc(aCeros.contenido.length))
    writeFileSync(join(s.copias, 'ficheros', bueno.nombre), bueno.contenido)
    // Y el temporal de una noche que se cortó de golpe (sin tiempo de borrarlo).
    writeFileSync(join(s.copias, 'ficheros', `.parcial-${bueno.nombre}`), bueno.contenido.subarray(0, 1000))

    const r = s.noche('2026-11-07-033000')
    expect(r.codigo, r.salida).toBe(0)
    for (const { nombre, contenido } of [cortado, aCeros, bueno]) expect(readFileSync(join(s.copias, 'ficheros', nombre)).equals(contenido), nombre).toBe(true)
    expect(readdirSync(join(s.copias, 'ficheros')).sort()).toEqual([cortado.nombre, aCeros.nombre, bueno.nombre].sort())
  })

  it('uno que no casa con su nombre no se guarda (y los demás sí): la noche falla y lo dice', () => {
    const s = servidor()
    const bueno = s.instalador(1 << 20)
    const malo = s.instalador(1 << 20)
    writeFileSync(join(s.datos, 'ficheros', malo.nombre), Buffer.from('roto'))

    const r = s.noche('2026-11-07-033000')
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain(malo.nombre)
    expect(readdirSync(join(s.copias, 'ficheros'))).toEqual([bueno.nombre])
    expect(s.diarias()).toEqual(['2026-11-07-033000'])
  })
})

describe('qué copias se quedan', () => {
  for (const falla of ['vacia', 'sin-json'] as const) {
    it(`una que falla (${falla}) no cuenta como copia: no se queda como la de su semana ni deja fuera a las buenas`, () => {
      const s = servidor()
      // 41 noches (del 28 de septiembre al 7 de noviembre); el domingo 11 de octubre, la última de su semana, falla.
      for (const n of noches('2026-09-28', '2026-11-07')) {
        const r = s.noche(n, n.startsWith('2026-10-11') ? { falla } : {})
        expect(r.codigo, `${n}: ${r.salida}`).toBe(n.startsWith('2026-10-11') ? 1 : 0)
      }
      const quedan = s.diarias()
      for (const d of quedan) expect(existsSync(join(s.copias, 'diarias', d, 'copia.json')), d).toBe(true)
      // La semana 41 se queda con la última buena (el sábado), y la que falló ya no está.
      expect(quedan).toContain('2026-10-10-033000')
      expect(quedan).not.toContain('2026-10-11-033000')
      // Las 14 últimas buenas, y la última buena de cada semana de antes.
      expect(quedan).toEqual(['2026-10-04-033000', '2026-10-10-033000', '2026-10-18-033000', ...noches('2026-10-25', '2026-11-07')])
    }, 30_000)   // 41 noches de copias con el script de verdad: con la suite entera en marcha pasa de 5 s
  }

  it('la que falló se queda un día, para ver qué pasó, sin contar; pasado un día, se borra', () => {
    const s = servidor()
    expect(s.noche('2026-11-01-033000', { falla: 'sin-json' }).codigo).toBe(1)
    // Unas horas después, una copia a mano sale bien: la que falló sigue ahí.
    expect(s.noche('2026-11-01-153000').codigo).toBe(0)
    expect(s.diarias()).toEqual(['2026-11-01-033000', '2026-11-01-153000'])
    expect(s.noche('2026-11-02-033000').codigo).toBe(0)
    expect(s.diarias()).toContain('2026-11-01-033000')
    expect(s.noche('2026-11-03-033000').codigo).toBe(0)
    expect(s.diarias()).toEqual(['2026-11-01-153000', '2026-11-02-033000', '2026-11-03-033000'])
  })

  it('una copia de verdad (la orden del Faro) cuenta como copia', () => {
    const s = servidor()
    const faro = join(s.dir, 'bin', 'faro-de-verdad')
    writeFileSync(faro, `#!/bin/bash\nexec ${process.execPath} --disable-warning=ExperimentalWarning ${CLI} "$@"\n`, { mode: 0o755 })
    const env = { FARO_URL: URL_FARO }
    // Una diaria de hace semanas que falló sin dejar copia.json: la de verdad la tiene que dejar fuera de la cuenta.
    mkdirSync(join(s.copias, 'diarias', '2026-09-01-033000'), { recursive: true })
    const r = s.noche('2026-11-07-033000', { faro, env })
    expect(r.codigo, r.salida).toBe(0)
    expect(s.diarias()).toEqual(['2026-11-07-033000'])
    expect(JSON.parse(readFileSync(join(s.copias, 'diarias', '2026-11-07-033000', 'copia.json'), 'utf8'))).toMatchObject({ usuarios: 0 })
  })
})
