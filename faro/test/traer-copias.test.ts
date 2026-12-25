// desplegar/traer-copias.sh: la copia fuera del servidor, la que se trae el PC del creador. Con rsync de verdad, contra
// una carpeta de copias como la que deja copia-noche.sh (y, por ssh, con un ssh fingido que la sirve desde un HOME de
// mentira). Lo que no puede fallar el día que hace falta: que lo traído esté entero (una diaria que no casa con su
// copia.json no se guarda; un instalador que no casa con su nombre se quita), que una traída cortada no deje nada con
// nombre de bueno, que lo que se borra en el servidor siga aquí, que el servidor no pueda echar de aquí las copias
// buenas con los nombres que pone, y que una copia que se ha parado se vea.
//
// Las pruebas van con una zona fija, UTC+14 (la más adelantada que hay), y calculan las fechas en ella: el aviso de
// copia vieja mira el calendario de este equipo, así que una prueba en el borde de los 3 días no puede depender de la
// zona de la máquina que la pasa. Y con 14 horas de adelanto, la diaria de «hoy» ya es de mañana en UTC: el límite del
// futuro tiene que dejarla entrar.
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { URL_FARO } from './ayuda.ts'

const SCRIPT = fileURLToPath(new URL('../desplegar/traer-copias.sh', import.meta.url))
const COPIA_NOCHE = fileURLToPath(new URL('../desplegar/copia-noche.sh', import.meta.url))
const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
const donde = (orden: string) => spawnSync('/bin/sh', ['-c', `command -v ${orden}`], { encoding: 'utf8' }).stdout.trim()
const RSYNC = donde('rsync')
const PYTHON = donde('python3')

/** La zona de las pruebas, en la forma POSIX que entiende glibc sin tzdata, y su adelanto sobre UTC. */
const TZ = '<+14>-14'
const ADELANTO = 14 * 3_600_000

const carpetas: string[] = []
afterAll(() => { for (const d of carpetas) rmSync(d, { recursive: true, force: true }) })

const sha = (alg: 'sha256' | 'sha512', b: Buffer) => createHash(alg).update(b).digest('hex')
/** Un instante (en UTC) como nombre de diaria, AAAA-MM-DD-HHMMSS. */
const aNombre = (ms: number) => {
  const iso = new Date(ms).toISOString()
  return `${iso.slice(0, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}`
}
/** El nombre de una diaria de hace `dias` días en la zona de las pruebas, como lo pone copia-noche.sh a las 03:30. */
const fecha = (dias: number) => `${aNombre(Date.now() + ADELANTO - dias * 86_400_000).slice(0, 10)}-033000`

/** Pasa `prueba` dentro de un mismo día de la zona: si cambia de día mientras corre (la medianoche), la repite. */
function enUnSoloDia(prueba: () => void) {
  for (let i = 0; ; i++) {
    const dia = fecha(0)
    try { prueba(); return } catch (err) { if (i > 0 || fecha(0) === dia) throw err }
  }
}

/** Un servidor (su HOME, con la carpeta de copias donde la deja copia-noche.sh) y un PC (la carpeta donde se traen). */
function escena() {
  const dir = mkdtempSync(join(tmpdir(), 'faro-traer-'))
  carpetas.push(dir)
  const casa = join(dir, 'servidor')
  const copias = join(casa, '.local/share/esme-faro/copias')
  const aqui = join(dir, 'pc', 'copias del servidor')
  const bin = join(dir, 'bin'), registro = join(dir, 'ssh.registro')
  for (const d of [join(copias, 'diarias'), join(copias, 'ficheros'), bin]) mkdirSync(d, { recursive: true })
  // ssh fingido: apunta cada argumento en su línea (para ver que ninguno llega partido) y hace lo que haría el de
  // verdad en el servidor: la orden, con el HOME del servidor. Con SSH_CAIDO, el servidor no responde.
  writeFileSync(join(bin, 'ssh'), `#!/bin/bash
{ echo "== ssh"; printf '%s\\n' "$@"; } >> "${registro}"
[ -n "\${SSH_CAIDO:-}" ] && { echo "ssh: connect to host 100.64.0.7 port 22: Connection timed out" >&2; exit 255; }
[ -n "\${SSH_CAE_EN:-}" ] && [[ "$*" == *"\${SSH_CAE_EN}"* ]] && { echo "ssh: Connection reset by peer" >&2; exit 255; }
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o|-i|-l|-p|-F|-J) shift 2 ;;
    -*) shift ;;
    *) shift; break ;;
  esac
done
cd "${casa}" && exec /bin/bash -c "$*"
`, { mode: 0o755 })
  // rsync que se corta a media traída (después de traer algo) cuando lo que trae es FALLA.
  writeFileSync(join(bin, 'rsync'), `#!/bin/bash
for a in "$@"; do
  if [ -n "\${FALLA:-}" ] && [[ "$a" == *"\${FALLA}"* ]]; then "${RSYNC}" "$@"; echo "rsync: connection unexpectedly closed" >&2; exit 12; fi
done
exec "${RSYNC}" "$@"
`, { mode: 0o755 })
  const env = (extra: Record<string, string> = {}) => ({ PATH: `${bin}:/usr/bin:/bin:${dirname(PYTHON)}`, HOME: join(dir, 'pc'), TZ, ...extra })
  return {
    dir, copias, aqui, registro,
    /** Una diaria como la deja `faro copia`: la base, el secreto y, al final, copia.json con el sha256 de la base. Con
     *  `json`, el copia.json es ese (le llega el sha256 de la base). */
    diaria(nombre: string, o: { sinJson?: boolean; malSha?: boolean; json?: (sha256: string) => string } = {}) {
      const d = join(copias, 'diarias', nombre)
      mkdirSync(d, { recursive: true })
      const base = randomBytes(4096)
      writeFileSync(join(d, 'faro.db'), base)
      writeFileSync(join(d, 'secreto'), 'secreto-de-prueba\n')
      if (!o.sinJson) {
        const s = o.malSha ? sha('sha256', randomBytes(8)) : sha('sha256', base)
        writeFileSync(join(d, 'copia.json'), o.json ? o.json(s) : `${JSON.stringify({ carpeta: d, usuarios: 1, sha256: s, hecha: '2026-11-08T03:30:00Z' }, null, 2)}\n`)
      }
      return d
    },
    /** Un instalador como lo guarda el Faro: con su sha512 por nombre (o, roto, con el nombre de otro contenido). */
    instalador(o: { roto?: boolean } = {}) {
      const contenido = randomBytes(64 << 10)
      const nombre = sha('sha512', o.roto ? randomBytes(8) : contenido)
      writeFileSync(join(copias, 'ficheros', nombre), contenido)
      return nombre
    },
    /** Una diaria que ya está aquí (solo su carpeta: la retención y el aviso miran los nombres). */
    yaAqui(nombre: string) { mkdirSync(join(aqui, 'diarias', nombre), { recursive: true }) },
    traer(args: string[], extra: Record<string, string> = {}) {
      const r = spawnSync('/bin/bash', [SCRIPT, ...args], { env: env(extra), encoding: 'utf8', timeout: 60_000 })
      return { codigo: r.status, salida: `${r.stdout}${r.stderr}` }
    },
    /** Traer en local: --desde es la carpeta de copias. */
    local(mas: string[] = [], extra: Record<string, string> = {}) { return this.traer(['--desde', copias, '--a', aqui, ...mas], extra) },
    /** Por ssh, al servidor fingido. */
    porSsh(mas: string[] = [], extra: Record<string, string> = {}) { return this.traer(['--desde', 'ubuntu@100.64.0.7', '--a', aqui, ...mas], extra) },
    diarias: () => existsSync(join(aqui, 'diarias')) ? readdirSync(join(aqui, 'diarias')).sort() : [],
    ficheros: () => existsSync(join(aqui, 'ficheros')) ? readdirSync(join(aqui, 'ficheros')).sort() : [],
    /** Las llamadas a ssh, cada una con sus argumentos. */
    llamadas: () => existsSync(registro) ? readFileSync(registro, 'utf8').split('== ssh\n').filter(Boolean).map((l) => l.trimEnd().split('\n')) : [],
    env,
  }
}

describe.skipIf(!RSYNC || !PYTHON || !donde('flock'))('traer las copias del servidor a otro equipo', () => {
  it('trae solo las diarias enteras y comprobadas, y los instaladores que casan con su nombre', () => {
    const e = escena()
    const buenas = [fecha(3), fecha(2)]
    for (const n of buenas) e.diaria(n)
    // Un fichero ejecutable en el servidor llega aquí como uno normal: los permisos son los de aquí.
    const ejecutable = join(e.copias, 'diarias', buenas[0], 'un-script')
    writeFileSync(ejecutable, '#!/bin/sh\necho hola\n')
    chmodSync(ejecutable, 0o755)
    const mala = fecha(1)
    e.diaria(mala, { malSha: true })
    e.diaria(fecha(0), { sinJson: true }) // a medias: la copia de esta noche todavía no ha acabado
    const raro = `${fecha(4)}; touch PWNED`
    e.diaria(raro) // un nombre que no es de copia-noche.sh no llega nunca a una orden
    symlinkSync('/etc/hostname', join(e.copias, 'diarias', buenas[0], 'enlace'))
    const bien = [e.instalador(), e.instalador()].sort()
    const roto = e.instalador({ roto: true })
    writeFileSync(join(e.copias, 'ficheros', 'notas.txt'), 'no es un instalador')
    writeFileSync(join(e.copias, 'ficheros', '.oculto'), 'tampoco')
    mkdirSync(join(e.copias, 'ficheros', 'subcarpeta'))

    const r = e.traer(['--desde', e.copias, '--a', e.aqui])
    expect(r.codigo).toBe(1) // la diaria que no casa, el nombre raro y el instalador roto
    expect(r.salida).toContain(`La diaria ${mala} llegó, pero su base no casa con su copia.json`)
    expect(r.salida).toContain(`«${raro}», que no tiene la forma de las de copia-noche.sh: no se trae`)
    expect(r.salida).toContain(`El instalador ${roto} llegó roto`)
    expect(r.salida).toContain('«notas.txt», que no es un instalador')
    expect(e.diarias()).toEqual(buenas)
    expect(e.ficheros()).toEqual(bien)
    expect(existsSync(join(e.dir, 'PWNED')) || existsSync(join(e.copias, 'PWNED'))).toBe(false)
    // Lo traído, entero y solo con los permisos de aquí; y sin el enlace (no llega nada que no sea un fichero normal).
    for (const n of buenas) {
      const d = join(e.aqui, 'diarias', n)
      expect(readFileSync(join(d, 'faro.db'))).toEqual(readFileSync(join(e.copias, 'diarias', n, 'faro.db')))
      expect(statSync(d).mode & 0o777).toBe(0o700)
      for (const f of readdirSync(d)) expect(statSync(join(d, f)).mode & 0o777, f).toBe(0o600)
      expect(existsSync(join(d, 'enlace'))).toBe(false)
    }
    expect(existsSync(join(e.aqui, 'diarias', buenas[0], 'un-script'))).toBe(true)
    for (const n of bien) expect(sha('sha512', readFileSync(join(e.aqui, 'ficheros', n)))).toBe(n)
    expect(statSync(e.aqui).mode & 0o777).toBe(0o700)
    expect(readdirSync(join(e.aqui, 'diarias')).filter((n) => n.startsWith('.'))).toEqual([])
  })

  it('lo que se borra en el servidor sigue aquí, y lo traído no se vuelve a traer', () => {
    const e = escena()
    const [a, b] = [fecha(1), fecha(0)]
    e.diaria(a); e.diaria(b)
    const i = e.instalador()
    const r1 = e.local()
    expect(r1.codigo).toBe(0)
    expect(r1.salida).toContain('Traídas 2 diarias y 1 instaladores nuevos. Aquí hay 2 diarias')

    // Alguien entra en el servidor y borra sus copias: las de aquí siguen.
    rmSync(join(e.copias, 'diarias'), { recursive: true })
    rmSync(join(e.copias, 'ficheros', i))
    mkdirSync(join(e.copias, 'diarias'))
    const r2 = e.local()
    expect(r2.salida).toContain('Traídas 0 diarias y 0 instaladores nuevos. Aquí hay 2 diarias')
    expect(r2.codigo).toBe(0)
    expect(e.diarias()).toEqual([a, b])
    expect(e.ficheros()).toEqual([i])
  })

  it('se quedan las --quedan más nuevas, y las que se quitaron aquí no se vuelven a traer en cada traída', () => {
    const e = escena()
    e.yaAqui(fecha(9)) // una de aquí, más vieja que todas
    const todas = [5, 4, 3, 2, 1].map(fecha)
    for (const n of todas) e.diaria(n)
    const r = e.local(['--quedan', '3', '--semanas', '0'])
    expect(r.codigo, r.salida).toBe(0)
    expect(r.salida).toContain('Traídas 5 diarias')
    expect(e.diarias()).toEqual(todas.slice(-3))
    expect(r.salida).toContain(`Aquí hay 3 diarias; la última, de ${fecha(1).slice(0, 10)}`)
    // El servidor sigue teniendo las dos más viejas (como las semanales de copia-noche.sh): no se bajan otra vez.
    const otra = e.local(['--quedan', '3', '--semanas', '0'])
    expect(otra.codigo, otra.salida).toBe(0)
    expect(otra.salida).toContain('Traídas 0 diarias')
    expect(e.diarias()).toEqual(todas.slice(-3))
  })

  it('además, se queda la más nueva de cada una de las --semanas semanas más recientes, como en copia-noche.sh', () => {
    const e = escena()
    // Semanas ISO de 2026: la 23 (3 de junio), la 24 (10), la 25 (17), la 26 (lunes 22 y miércoles 24), la 27 (lunes 29,
    // y miércoles 1 de julio dos veces) y la 28 (lunes 6 y miércoles 8).
    for (const n of ['2026-06-03-033000', '2026-06-10-033000', '2026-06-17-033000', '2026-06-22-033000', '2026-06-24-033000',
      '2026-06-29-033000', '2026-07-01-033000', '2026-07-01-153000', '2026-07-06-033000', '2026-07-08-033000']) e.yaAqui(n)
    const hoy = fecha(0)
    e.diaria(hoy)
    const r = e.local(['--quedan', '2', '--semanas', '4'])
    expect(r.codigo, r.salida).toBe(0)
    // Las 2 más nuevas (la de hoy y la del 8 de julio) y la más nueva de las 4 semanas más recientes: la de hoy, la 28,
    // la 27 (la de la tarde del 1 de julio) y la 26 (la del 24 de junio).
    expect(e.diarias()).toEqual(['2026-06-24-033000', '2026-07-01-153000', '2026-07-08-033000', hoy])

    // Sin --semanas, son 12: con una diaria por semana en 13 semanas de antes y la de hoy, se van las dos más viejas.
    const f = escena()
    const miercoles = Array.from({ length: 13 }, (_, i) => aNombre(Date.UTC(2026, 3, 1 + 7 * i, 3, 30)))
    for (const n of miercoles) f.yaAqui(n)
    f.diaria(hoy)
    const rf = f.local(['--quedan', '1'])
    expect(rf.codigo, rf.salida).toBe(0)
    expect(f.diarias()).toEqual([...miercoles.slice(2), hoy])
  })

  it('una traída cortada no deja nada con nombre de buena, y la siguiente la trae entera', () => {
    const e = escena()
    const [a, b] = [fecha(1), fecha(0)]
    e.diaria(a); e.diaria(b)
    // Lo que dejó un apagón: el resto de una diaria que sigue en el servidor, y el de una que allí ya no está.
    for (const resto of [`.llegando-${a}`, '.llegando-2026-01-01-033000']) {
      mkdirSync(join(e.aqui, 'diarias', resto), { recursive: true })
      writeFileSync(join(e.aqui, 'diarias', resto, 'faro.db'), 'a medias')
    }

    const r1 = e.local([], { FALLA: b })
    expect(r1.codigo).toBe(1)
    expect(r1.salida).toContain(`La diaria ${b} no se pudo traer: se intentará la próxima vez.`)
    expect(e.diarias()).toEqual([a])

    const r2 = e.local()
    expect(r2.codigo).toBe(0)
    expect(e.diarias()).toEqual([a, b])
    expect(readFileSync(join(e.aqui, 'diarias', b, 'faro.db'))).toEqual(readFileSync(join(e.copias, 'diarias', b, 'faro.db')))
  })

  it('la traída se para en la primera diaria que falla: esa se vuelve a pedir la vez siguiente, y las de después no la dejan atrás', () => {
    const e = escena()
    const [a, b, c] = [fecha(2), fecha(1), fecha(0)]
    for (const n of [a, b, c]) e.diaria(n)
    const r1 = e.local([], { FALLA: b })
    expect(r1.codigo).toBe(1)
    expect(e.diarias()).toEqual([a])
    const r2 = e.local()
    expect(r2.codigo, r2.salida).toBe(0)
    expect(e.diarias()).toEqual([a, b, c])

    // Lo mismo si llega, pero no casa con su copia.json: cuando el servidor la arregla, se trae.
    const f = escena()
    f.diaria(a); f.diaria(b, { malSha: true }); f.diaria(c)
    expect(f.local().codigo).toBe(1)
    expect(f.diarias()).toEqual([a])
    rmSync(join(f.copias, 'diarias', b), { recursive: true })
    f.diaria(b)
    expect(f.local().codigo).toBe(0)
    expect(f.diarias()).toEqual([a, b, c])
  })

  it('el servidor no echa de aquí las copias buenas con los nombres que pone: del futuro o muchas del mismo día', () => {
    const e = escena()
    const buenas = [4, 3, 2, 1, 0].map(fecha)
    for (const n of buenas) e.diaria(n)
    expect(e.local(['--quedan', '5', '--semanas', '0']).codigo).toBe(0)
    expect(e.diarias()).toEqual(buenas)

    // El servidor (roto, o en malas manos) borra las suyas y ofrece otras, todas con su copia.json en regla.
    rmSync(join(e.copias, 'diarias'), { recursive: true })
    mkdirSync(join(e.copias, 'diarias'))
    const futuras = [1, 2, 3, 4, 5].map((i) => `2099-01-0${i}-000000`)
    const pasadoManana = aNombre(Date.now() + 2 * 86_400_000)
    const hoy = fecha(0).slice(0, 10)
    const delDia = ['040000', '050000', '060000'].map((h) => `${hoy}-${h}`)
    for (const n of [...futuras, pasadoManana, ...delDia]) e.diaria(n)
    const r = e.local(['--quedan', '5', '--semanas', '0'])
    expect(r.codigo).toBe(1)
    for (const n of [...futuras, pasadoManana]) expect(r.salida).toContain(`«${n}», que es del futuro: no se trae`)
    expect(r.salida).toContain(`El servidor ofrece más copias del ${hoy} de las que hace`)
    expect(r.salida).toContain('no se borra ninguna copia de aquí')
    // Las buenas siguen todas. Del día de hoy entra una más (copia-noche.sh hace una por noche, y otra a mano cabe).
    expect(e.diarias()).toEqual([...buenas, delDia[0]])
    // Y el aviso de copia vieja sigue mirando una fecha de verdad.
    expect(r.salida).toContain(`la última, de ${hoy}`)
  })

  it('un nombre con una fecha u hora que no existen no se trae, aunque sea del pasado', () => {
    const e = escena()
    const imposibles = ['2026-02-30-120000', '2026-11-01-256000', '2026-06-31-033000']
    for (const n of imposibles) e.diaria(n)
    const buena = fecha(0)
    e.diaria(buena)
    const r = e.local()
    expect(r.codigo).toBe(1)
    for (const n of imposibles) expect(r.salida).toContain(`«${n}», que no es una fecha y hora reales: no se trae`)
    expect(e.diarias()).toEqual([buena])
  })

  it('una hora que aquí no existe por el cambio de hora (y en el servidor, en UTC, sí) se trae', () => {
    const e = escena()
    // El 29 de marzo de 2026, en la España peninsular, de las 02:00 se pasa a las 03:00: las 02:30 no existen aquí.
    const n = '2026-03-29-023000'
    e.diaria(n)
    e.diaria(fecha(0))
    const r = e.local([], { TZ: 'CET-1CEST,M3.5.0,M10.5.0/3' })
    expect(r.codigo, r.salida).toBe(0)
    expect(e.diarias()).toEqual([n, fecha(0)])
  })

  it('una diaria de un servidor que va por delante (otra zona) sí se trae: el futuro empieza un día después de ahora', () => {
    const e = escena()
    const n = aNombre(Date.now() + 13 * 3_600_000)
    e.diaria(n)
    const r = e.local()
    expect(r.codigo, r.salida).toBe(0)
    expect(e.diarias()).toEqual([n])
  })

  it('una diaria del futuro que ya estaba aquí (de antes de esto) no se cuenta ni se borra, y no impide traer las nuevas', () => {
    const e = escena()
    e.yaAqui('2099-01-01-000000')
    const n = fecha(0)
    e.diaria(n)
    const r = e.local(['--quedan', '1', '--semanas', '0'])
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('aquí hay una diaria, 2099-01-01-000000, que es del futuro')
    expect(r.salida).toContain(`Aquí hay 1 diarias; la última, de ${n.slice(0, 10)}`)
    expect(e.diarias()).toEqual([n, '2099-01-01-000000'])
  })

  it('el copia.json se lee como JSON: da igual cómo esté sangrado, y solo vale el sha256 de arriba del todo', () => {
    const e = escena()
    const compacta = fecha(1), escondida = fecha(0)
    e.diaria(compacta, { json: (s) => JSON.stringify({ usuarios: 1, sha256: s }) })
    // El sha256 bueno, pero dentro de otra cosa: no es el de la copia.
    e.diaria(escondida, { json: (s) => `${JSON.stringify({ usuarios: 1, otra: { sha256: s } }, null, 2)}\n` })
    const r = e.local()
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain(`La diaria ${escondida} llegó, pero su base no casa con su copia.json`)
    expect(e.diarias()).toEqual([compacta])

    // Y un copia.json de más de 1 MiB no se lee, aunque sea JSON y diga el sha256 bueno: eso no lo escribe `faro copia`.
    const g = escena()
    const grande = fecha(0)
    g.diaria(grande, { json: (s) => `${JSON.stringify({ sha256: s })}${' '.repeat(1 << 20)}` })
    const rg = g.local()
    expect(rg.codigo).toBe(1)
    expect(rg.salida).toContain(`La diaria ${grande} llegó, pero su base no casa con su copia.json`)
    expect(g.diarias()).toEqual([])
  })

  it('una diaria hecha por el código de verdad (copia-noche.sh con `faro copia`) se trae', () => {
    const e = escena()
    const faro = join(e.dir, 'bin', 'faro-de-verdad')
    writeFileSync(faro, `#!/bin/bash\nexec ${process.execPath} --disable-warning=ExperimentalWarning ${CLI} "$@"\n`, { mode: 0o755 })
    const noche = spawnSync('/bin/bash', [COPIA_NOCHE], {
      env: { PATH: '/usr/bin:/bin', TZ, ESME_COPIAS: e.copias, FARO_DATOS: join(e.dir, 'datos'), ESME_FARO: faro, FARO_URL: URL_FARO },
      encoding: 'utf8', timeout: 60_000,
    })
    expect(noche.status, `${noche.stdout}${noche.stderr}`).toBe(0)
    const hechas = readdirSync(join(e.copias, 'diarias'))
    expect(hechas).toHaveLength(1)
    const r = e.local()
    expect(r.codigo, r.salida).toBe(0)
    expect(e.diarias()).toEqual(hechas)
    expect(readFileSync(join(e.aqui, 'diarias', hechas[0], 'faro.db'))).toEqual(readFileSync(join(e.copias, 'diarias', hechas[0], 'faro.db')))
  }, 30_000)

  it('un instalador que se borró aquí y vuelve a llegar se comprueba otra vez: si llega roto, se quita', () => {
    const e = escena()
    e.diaria(fecha(0))
    const i = e.instalador()
    expect(e.local().codigo).toBe(0)
    // El registro apunta, con el nombre, qué fichero se comprobó: su inodo, su tamaño y su ctime.
    const st = statSync(join(e.aqui, 'ficheros', i))
    expect(readFileSync(join(e.aqui, 'ficheros.comprobados'), 'utf8')).toMatch(new RegExp(`^${i} ${st.ino} ${st.size} \\d+\\.\\d{9}\\n$`))
    rmSync(join(e.aqui, 'ficheros', i))
    // En el servidor se estropea, con el mismo nombre y el mismo tamaño.
    writeFileSync(join(e.copias, 'ficheros', i), randomBytes(64 << 10))
    const r = e.local()
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain(`El instalador ${i} llegó roto`)
    expect(e.ficheros()).toEqual([])
  })

  it('el registro de antes (solo con los nombres) se rehace: lo de aquí se comprueba otra vez, sin contarlo como nuevo', () => {
    const e = escena()
    e.diaria(fecha(0))
    const i = e.instalador()
    expect(e.local().codigo).toBe(0)
    writeFileSync(join(e.aqui, 'ficheros.comprobados'), `${i}\n`)
    const r = e.local()
    expect(r.codigo, r.salida).toBe(0)
    expect(r.salida).toContain('Traídas 0 diarias y 0 instaladores nuevos')
    expect(readFileSync(join(e.aqui, 'ficheros.comprobados'), 'utf8')).toMatch(new RegExp(`^${i} \\d+ ${64 << 10} `))
  })

  it('si no llega a ver los instaladores, lo dice y acaba con error; las diarias se traen igual', () => {
    const e = escena()
    const n = fecha(0)
    e.diaria(n)
    e.instalador()
    const r = e.porSsh([], { SSH_CAE_EN: 'if [ -d ficheros ]' })
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('No llego a los instaladores de ubuntu@100.64.0.7')
    expect(e.diarias()).toEqual([n])
    expect(e.ficheros()).toEqual([])
  })

  it('un instalador que ya está aquí no se pisa aunque cambie en el servidor', () => {
    const e = escena()
    e.diaria(fecha(0))
    const i = e.instalador()
    expect(e.local().codigo).toBe(0)
    const bueno = readFileSync(join(e.aqui, 'ficheros', i))
    writeFileSync(join(e.copias, 'ficheros', i), randomBytes(1000))
    const r = e.local()
    expect(r.codigo, r.salida).toBe(0)
    expect(readFileSync(join(e.aqui, 'ficheros', i)).equals(bueno)).toBe(true)
  })

  it('si los instaladores no se traen enteros, lo dice y acaba con error; las diarias se traen igual, y no se borra nada', () => {
    const e = escena()
    const [a, b, n] = [fecha(2), fecha(1), fecha(0)]
    e.yaAqui(a); e.yaAqui(b)
    e.diaria(n)
    e.instalador()
    const r = e.local(['--quedan', '2', '--semanas', '0'], { FALLA: '/ficheros/' })
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('Los instaladores no se trajeron enteros')
    // Con --quedan 2 sobraría la más vieja, pero una traída en la que algo falló no quita copias.
    expect(r.salida).toContain('no se borra ninguna copia de aquí')
    expect(e.diarias()).toEqual([a, b, n])
  })

  it('una sola traída a la vez', () => {
    const e = escena()
    e.diaria(fecha(0))
    mkdirSync(e.aqui, { recursive: true })
    // La otra traída tiene el cerrojo (en otro descriptor, que esta no cierra) mientras esta empieza.
    const r = spawnSync('/bin/bash', ['-c', 'exec 8> "$1/.traer.lock"; flock 8; /bin/bash "$0" --desde "$2" --a "$1"; echo "salió con $?"', SCRIPT, e.aqui, e.copias], { env: e.env(), encoding: 'utf8', timeout: 30_000 })
    expect(`${r.stdout}${r.stderr}`).toContain('Ya hay otra traída en marcha: esta no hace nada.')
    expect(r.stdout).toContain('salió con 0')
    expect(e.diarias()).toEqual([])
  })

  it('por ssh: con la llave, la orden del proxy y el alias de la llave del servidor, cada uno en un solo argumento', () => {
    const e = escena()
    const n = fecha(0)
    e.diaria(n)
    const i = e.instalador()
    const llave = join(e.dir, 'mi llave')
    writeFileSync(llave, 'no es una llave')
    const proxy = '/opt/con espacios/tailscale --socket="/run/con espacios/ts.sock" nc %h %p'
    const r = e.porSsh(['--llave', llave, '--proxy-command', proxy, '--alias-llave', '198.51.100.10'])
    expect(r.salida).toContain('Traídas 1 diarias y 1 instaladores nuevos')
    expect(r.codigo).toBe(0)
    expect(e.diarias()).toEqual([n])
    expect(e.ficheros()).toEqual([i])
    // Cada llamada a ssh (las órdenes y las de rsync) lleva las opciones enteras: ninguna partida por sus espacios.
    const llamadas = e.llamadas()
    expect(llamadas.length).toBeGreaterThanOrEqual(4)
    for (const a of llamadas) {
      expect(a).toContain(`ProxyCommand=${proxy}`)
      expect(a).toContain('HostKeyAlias=198.51.100.10')
      expect(a).toContain('BatchMode=yes')
      expect(a[a.indexOf('-i') + 1]).toBe(llave)
    }
  })

  it('si el servidor no responde, lo dice, no intenta nada más ni toca nada de aquí: 75 si lo de aquí está al día, 76 si no', () => {
    const e = escena()
    e.yaAqui(fecha(1))
    const r = e.porSsh([], { SSH_CAIDO: '1' })
    expect(r.codigo).toBe(75)
    expect(r.salida).toContain('no llego a las copias de ubuntu@100.64.0.7')
    expect(r.salida).toContain('Aquí hay 1 diarias')
    expect(e.diarias()).toEqual([fecha(1)])
    expect(e.llamadas()).toHaveLength(1) // ni los instaladores

    // Sin llegar y con lo de aquí viejo, ya no es «luego»: es 76, y el aviso se tiene que ver.
    rmSync(join(e.aqui, 'diarias', fecha(1)), { recursive: true })
    e.yaAqui(fecha(6))
    const vieja = e.porSsh([], { SSH_CAIDO: '1' })
    expect(vieja.codigo).toBe(76)
    expect(vieja.salida).toContain(`Ojo: la última copia de aquí es del ${fecha(6).slice(0, 10)}`)
    expect(e.diarias()).toEqual([fecha(6)])

    // Y sin ninguna copia, también 76.
    rmSync(join(e.aqui, 'diarias', fecha(6)), { recursive: true })
    const vacia = e.porSsh([], { SSH_CAIDO: '1' })
    expect(vacia.codigo).toBe(76)
    expect(vacia.salida).toContain('Ojo: aquí todavía no hay ninguna copia.')
  })

  it('--solo-mirar no va a ningún sitio: dice cómo está lo de aquí, 75 si está al día y 76 si está viejo o vacío', () => {
    const e = escena()
    const vacio = e.traer(['--solo-mirar', '--a', e.aqui])
    expect(vacio.codigo).toBe(76)
    expect(vacio.salida).toContain('Ojo: aquí todavía no hay ninguna copia.')
    expect(existsSync(e.aqui)).toBe(false) // mirar no crea nada

    e.yaAqui(fecha(1))
    e.diaria(fecha(0)) // el servidor tiene una nueva, pero mirar no la trae
    const alDia = e.traer(['--solo-mirar', '--desde', 'ubuntu@100.64.0.7', '--a', e.aqui])
    expect(alDia.codigo).toBe(75)
    expect(alDia.salida).toContain(`Aquí hay 1 diarias; la última, de ${fecha(1).slice(0, 10)}`)
    expect(e.diarias()).toEqual([fecha(1)])

    rmSync(join(e.aqui, 'diarias', fecha(1)), { recursive: true })
    e.yaAqui(fecha(6))
    const vieja = e.traer(['--solo-mirar', '--a', e.aqui])
    expect(vieja.codigo).toBe(76)
    expect(vieja.salida).toContain(`Ojo: la última copia de aquí es del ${fecha(6).slice(0, 10)}`)
    // Ni una llamada al servidor, ni el cerrojo.
    expect(e.llamadas()).toEqual([])
    expect(existsSync(join(e.aqui, '.traer.lock'))).toBe(false)
  })

  it('una copia que se ha parado se ve: si la última de aquí es de hace más de 3 días, o no hay ninguna, acaba con error', () => {
    const e = escena()
    const vacia = e.local()
    expect(vacia.codigo).toBe(1)
    expect(vacia.salida).toContain('aquí todavía no hay ninguna copia')

    e.diaria(fecha(10))
    const vieja = e.local()
    expect(vieja.codigo).toBe(1)
    expect(vieja.salida).toContain(`Ojo: la última copia de aquí es del ${fecha(10).slice(0, 10)}`)

    e.diaria(fecha(0))
    expect(e.local().codigo).toBe(0)
  })

  it('el borde de los 3 días: una de hace 3 días no avisa, una de hace 4 sí', () => {
    enUnSoloDia(() => {
      const tres = escena()
      tres.diaria(fecha(3))
      const r3 = tres.local()
      expect(r3.salida).not.toContain('Ojo')
      expect(r3.codigo, r3.salida).toBe(0)

      const cuatro = escena()
      cuatro.diaria(fecha(4))
      const r4 = cuatro.local()
      expect(r4.codigo).toBe(1)
      expect(r4.salida).toContain(`Ojo: la última copia de aquí es del ${fecha(4).slice(0, 10)}`)
    })
  })

  it('con argumentos que no valen, no hace nada', () => {
    const e = escena()
    for (const args of [
      ['--desde', e.copias], ['--a', e.aqui], ['--solo-mirar'], ['--desde', e.copias, '--a'],
      ['--desde', e.copias, '--a', e.aqui, '--quedan', '0'], ['--desde', e.copias, '--a', e.aqui, '--quedan', '010'],
      ['--desde', e.copias, '--a', e.aqui, '--semanas', 'x'], ['--desde', e.copias, '--a', e.aqui, '--semanas', '08'],
      ['--desde', e.copias, '--a', e.aqui, '--borrar'],
      ['--desde', 'ubuntu@100.64.0.7', '--a', e.aqui, '--socks', '127.0.0.1:1056'],
      ['--desde', 'ubuntu@100.64.0.7', '--a', e.aqui, '--proxy-command', "nc 'x' %h %p"],
    ]) {
      const r = e.traer(args)
      expect(r.codigo, args.join(' ')).toBe(2)
    }
    expect(existsSync(e.aqui)).toBe(false)
    expect(e.llamadas()).toEqual([])
  })

  it('sin python3 no empieza: lo dice y sale con 2', () => {
    const e = escena()
    const vacia = join(e.dir, 'sin-nada')
    mkdirSync(vacia)
    const r = spawnSync('/bin/bash', [SCRIPT, '--desde', e.copias, '--a', e.aqui], { env: { PATH: vacia, HOME: join(e.dir, 'pc'), TZ }, encoding: 'utf8', timeout: 30_000 })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('falta python3')
    expect(existsSync(e.aqui)).toBe(false)
  })

  it('el temporizador no se queda colgado: una traída en marcha no espera a la otra', async () => {
    // Si la traída de antes se quedó colgada (la red), la siguiente sale enseguida y no se apila detrás.
    const e = escena()
    mkdirSync(e.aqui, { recursive: true })
    const otra = spawn('/bin/bash', ['-c', 'exec 8> "$0/.traer.lock"; flock 8; touch "$0/.lista"; sleep 20', e.aqui])
    try {
      for (let i = 0; i < 100 && !existsSync(join(e.aqui, '.lista')); i++) await new Promise((r) => setTimeout(r, 50))
      const t = Date.now()
      const r = e.local()
      expect(r.salida).toContain('Ya hay otra traída en marcha')
      expect(Date.now() - t).toBeLessThan(5_000)
    } finally {
      otra.kill('SIGKILL')
    }
  })
})
