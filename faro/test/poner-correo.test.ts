// desplegar/poner-correo.sh, en un servidor de mentira: faro.env de verdad en una carpeta temporal, y la línea de
// órdenes del Faro, systemctl y curl fingidos (cada uno apunta lo que se le pide). Lo que se comprueba es lo que no puede
// fallar el día que se pone el correo: que faro.env no tenga nunca una configuración sin probar ni a medias (tampoco si
// lo cortan), que la contraseña no salga por la terminal ni en una orden, y que llegue entera a la URL por rara que sea.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const SCRIPT = fileURLToPath(new URL('../desplegar/poner-correo.sh', import.meta.url))
const carpetas: string[] = []
afterAll(() => { for (const d of carpetas) rmSync(d, { recursive: true, force: true }) })

const ANTES = [
  '# El Faro de prueba en tu PC (en-tu-pc.sh).',
  'FARO_URL=https://esme-faro.ejemplo.ts.net',
  '# Para mandarlo de verdad: FARO_CORREO=smtp, con FARO_SMTP_URL y FARO_REMITENTE.',
  'FARO_CORREO=consola',
  'FARO_GOOGLE_SECRETO="no-se-toca"',
  '',
].join('\n')

// Lo que systemd (EnvironmentFile) y el envoltorio de bash leen igual en un valor sin comillas: systemd se come las
// barras invertidas; el envoltorio, no. Con solo estos caracteres los dos ven la misma contraseña.
const LINEA_SEGURA = /^FARO_SMTP_URL=[A-Za-z0-9%._~:@/?=-]+$/m

type Falla = 'prueba' | 'senal-en-prueba' | 'arranque' | 'siempre' | 'lento' | 'senal:INT' | 'senal:TERM' | 'senal:HUP'

/** Un servidor: CONF con su faro.env y unas órdenes fingidas. `falla` dice qué sale mal: la prueba del correo, el
 *  arranque con la configuración nueva (curl no responde mientras faro.env diga smtp), el arranque siempre, o una señal
 *  que llega a poner-correo.sh mientras espera a que el Faro responda con la configuración nueva. El esme-faro fingido
 *  guarda lo que ve en el momento de la prueba: el fichero de FARO_ENV (su ruta, su modo y su contenido) y faro.env. */
function servidor(falla?: Falla, o: { envoltorioViejo?: boolean; cpSenal?: 'faro.env.antes-correo' | '.faro.env.vuelta' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'faro-correo-sh-'))
  carpetas.push(dir)
  const conf = join(dir, 'conf'), bin = join(dir, 'bin'), reg = join(dir, 'registro'), visto = join(dir, 'visto')
  mkdirSync(conf); mkdirSync(bin); mkdirSync(visto)
  writeFileSync(join(conf, 'faro.env'), ANTES, { mode: 0o600 })
  writeFileSync(reg, '')
  writeFileSync(join(bin, 'esme-faro'), o.envoltorioViejo
    ? `#!/bin/bash\necho "esme-faro $*" >> "${reg}"\nexit 0\n`
    : `#!/bin/bash
# Lee la configuración de FARO_ENV si la hay (como el envoltorio de en-tu-pc.sh).
echo "esme-faro $*" >> "${reg}"
[ "$1" = probar-correo ] && [ "$2" = --correo ] || exit 2
[ -n "\${FARO_ENV:-}" ] && [ -f "$FARO_ENV" ] || exit 3
printf '%s' "$FARO_ENV" > "${visto}/ruta"
stat -c %a "$FARO_ENV" > "${visto}/modo"
cp "$FARO_ENV" "${visto}/nuevo"
cp "${conf}/faro.env" "${visto}/faro.env"
grep -q '^FARO_CORREO=smtp$' "$FARO_ENV" || exit 4
[ "${falla === 'senal-en-prueba' ? 'senal' : ''}" = senal ] && { echo "señal en la prueba" >> "${reg}"; kill -TERM "$PPID"; }
[ "${falla === 'prueba' ? 'falla' : ''}" = falla ] && { echo "El correo no salió (smtp.gmail.com:465): Invalid login: 535 not accepted" >&2; exit 1; }
echo "Correo de prueba mandado a $3"
`, { mode: 0o755 })
  writeFileSync(join(bin, 'systemctl'), `#!/bin/bash\necho "systemctl $*" >> "${reg}"\nexit 0\n`, { mode: 0o755 })
  const senal = falla?.startsWith('senal:') ? falla.slice(6) : ''
  writeFileSync(join(bin, 'curl'), `#!/bin/bash
case "${falla ?? ''}" in
  siempre) exit 7 ;;
  arranque) if grep -q '^FARO_CORREO=smtp$' "${conf}/faro.env"; then exit 7; fi ;;
  lento) if grep -q '^FARO_CORREO=smtp$' "${conf}/faro.env"; then /bin/sleep 1; fi ;;
  senal:*) if grep -q '^FARO_CORREO=smtp$' "${conf}/faro.env"; then echo "señal ${senal}" >> "${reg}"; kill -${senal} "$PPID"; exit 7; fi ;;
esac
exit 0
`, { mode: 0o755 })
  writeFileSync(join(bin, 'sleep'), '#!/bin/bash\nexit 0\n', { mode: 0o755 })
  // Un cp que, justo después de copiar a ese destino (la copia de antes, o el temporal de volver), manda TERM al
  // script, una sola vez.
  if (o.cpSenal) writeFileSync(join(bin, 'cp'), `#!/bin/bash
/bin/cp "$@"; r=$?
case "\${@: -1}" in */${o.cpSenal}) [ -e "${dir}/marca" ] || { : > "${dir}/marca"; echo "señal tras copiar a ${o.cpSenal}" >> "${reg}"; kill -TERM "$PPID"; } ;; esac
exit $r
`, { mode: 0o755 })
  const env = { PATH: `${bin}:/usr/bin:/bin`, HOME: dir, FARO_CONF: conf, ESME_FARO: join(bin, 'esme-faro'), LANG: 'C.UTF-8' }
  return {
    dir, conf, reg, bin, env,
    poner(clave: string | null, ...args: string[]) { return this.ponerCon(SCRIPT, clave, ...args) },
    ponerCon(script: string, clave: string | null, ...args: string[]) {
      const r = spawnSync('/bin/bash', [script, ...args], {
        input: clave === null ? '' : `${clave}\n`, env, encoding: 'utf8', timeout: 30_000,
      })
      return { codigo: r.status, salida: `${r.stdout}${r.stderr}` }
    },
    env_: () => readFileSync(join(conf, 'faro.env'), 'utf8'),
    registro: () => readFileSync(reg, 'utf8'),
    visto: (f: 'ruta' | 'modo' | 'nuevo' | 'faro.env') => readFileSync(join(visto, f), 'utf8'),
    /** Lo que no tiene que quedar en la carpeta: la copia de antes, el nuevo y el temporal de volver. */
    sobras: () => ['faro.env.antes-correo', '.faro.env.nuevo', '.faro.env.vuelta'].filter((f) => existsSync(join(conf, f))),
  }
}

const urlDe = (env: string) => new URL(/^FARO_SMTP_URL=(.*)$/m.exec(env)![1]!)

describe('poner-correo.sh', () => {
  it('prueba con la configuración nueva sin tocar faro.env, luego la pone, reinicia y no enseña la contraseña', () => {
    const s = servidor()
    const r = s.poner('abcd efgh ijkl mnop', '--usuario', 'usuario.prueba@example.com')
    expect(r.salida).toContain('Listo')
    expect(r.codigo).toBe(0)
    const env = s.env_()
    // Lo demás se queda tal cual; el correo de antes se va.
    expect(env).toContain('FARO_URL=https://esme-faro.ejemplo.ts.net\n')
    expect(env).toContain('FARO_GOOGLE_SECRETO="no-se-toca"\n')
    expect(env).not.toContain('FARO_CORREO=consola')
    expect(env.match(/^FARO_CORREO=/gm)).toHaveLength(1)
    expect(env).toContain('FARO_CORREO=smtp\n')
    expect(env).toContain('FARO_REMITENTE="Esme <usuario.prueba@example.com>"\n')
    expect(env).toMatch(LINEA_SEGURA)
    // Gmail: TLS de entrada, el usuario cifrado y la contraseña sin los espacios con que la enseña.
    const u = urlDe(env)
    expect(u.protocol).toBe('smtps:')
    expect(u.host).toBe('smtp.gmail.com:465')
    expect(decodeURIComponent(u.username)).toBe('usuario.prueba@example.com')
    expect(decodeURIComponent(u.password)).toBe('abcdefghijklmnop')
    expect(statSync(join(s.conf, 'faro.env')).mode & 0o777).toBe(0o600)
    // En el momento de la prueba, FARO_ENV apuntaba al nuevo (0600, con la configuración nueva) y faro.env era el viejo.
    expect(s.visto('ruta')).toBe(join(s.conf, '.faro.env.nuevo'))
    expect(s.visto('modo').trim()).toBe('600')
    expect(s.visto('nuevo')).toBe(env)
    expect(s.visto('faro.env')).toBe(ANTES)
    // Primero la prueba, luego el reinicio; la URL no va en ninguna orden, y no queda nada de más en la carpeta.
    const reg = s.registro()
    expect(reg.indexOf('esme-faro probar-correo --correo usuario.prueba@example.com')).toBeGreaterThanOrEqual(0)
    expect(reg.indexOf('systemctl --user restart esme-faro')).toBeGreaterThan(reg.indexOf('probar-correo'))
    expect(reg).not.toContain('abcdefghijklmnop')
    expect(reg).not.toContain('smtps://')
    expect(s.sobras()).toEqual([])
    expect(r.salida).not.toContain('abcd')
    expect(r.salida).not.toContain('abcdefghijklmnop')
  })

  it('una contraseña con cualquier carácter llega entera a la URL, y la línea se lee igual en systemd y en bash', () => {
    const s = servidor()
    const rara = `p@ss:wörd/%20?#&="'\\ $x`
    const r = s.poner(rara, '--usuario', 'yo+esme@ejemplo.org', '--servidor', 'smtp.ejemplo.org', '--puerto', '587', '--nombre', 'Esme Dev')
    expect(r.codigo).toBe(0)
    expect(s.env_()).toMatch(LINEA_SEGURA)
    const u = urlDe(s.env_())
    expect(u.protocol).toBe('smtp:')
    expect(u.searchParams.get('requireTLS')).toBe('true')
    expect(decodeURIComponent(u.username)).toBe('yo+esme@ejemplo.org')
    expect(decodeURIComponent(u.password)).toBe(rara)
    expect(s.env_()).toContain('FARO_REMITENTE="Esme Dev <yo+esme@ejemplo.org>"\n')
    expect(r.salida).not.toContain('wörd')
  })

  it('el correo de prueba va a --prueba cuando es otro que --usuario', () => {
    const s = servidor()
    expect(s.poner('abcdefghijklmnop', '--usuario', 'usuario.prueba@example.com', '--prueba', 'otra.persona@ejemplo.org').codigo).toBe(0)
    expect(s.registro()).toContain('esme-faro probar-correo --correo otra.persona@ejemplo.org\n')
    expect(s.registro()).not.toContain('--correo usuario.prueba@example.com')
    expect(s.env_()).toContain('FARO_REMITENTE="Esme <usuario.prueba@example.com>"\n')
  })

  it('al relanzarlo (otra contraseña, otro nombre) queda una sola línea de cada, la nueva, y un solo comentario', () => {
    const s = servidor()
    expect(s.poner('primera-clave-1', '--usuario', 'usuario.prueba@example.com').codigo).toBe(0)
    expect(s.poner('segunda-clave-2', '--usuario', 'usuario.prueba@example.com', '--nombre', 'Esme Dev').codigo).toBe(0)
    const env = s.env_()
    for (const clave of ['FARO_CORREO', 'FARO_SMTP_URL', 'FARO_REMITENTE']) expect(env.match(new RegExp(`^${clave}=`, 'gm')), clave).toHaveLength(1)
    expect(env.match(/^# El correo de verdad \(poner-correo\.sh/gm)).toHaveLength(1)
    expect(decodeURIComponent(urlDe(env).password)).toBe('segunda-clave-2')
    expect(env).not.toContain('primera-clave-1')
    expect(env).toContain('FARO_REMITENTE="Esme Dev <usuario.prueba@example.com>"\n')
    expect(env).toContain('FARO_URL=https://esme-faro.ejemplo.ts.net\n')
    expect(env).toContain('FARO_GOOGLE_SECRETO="no-se-toca"\n')
    // La segunda prueba se hizo con la segunda clave, y con el faro.env de la primera aún puesto.
    expect(s.visto('nuevo')).toContain('segunda-clave-2')
    expect(s.visto('faro.env')).toContain('primera-clave-1')
    expect(s.sobras()).toEqual([])
  })

  it('si el correo de prueba no sale, faro.env queda idéntico, sin copias ni nuevo, y el Faro ni se toca', () => {
    const s = servidor('prueba')
    const r = s.poner('abcdefghijklmnop', '--usuario', 'usuario.prueba@example.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('no salió')
    expect(r.salida).toContain('535')
    expect(r.salida).toContain('no he tocado faro.env')
    expect(s.env_()).toBe(ANTES)
    expect(s.registro()).not.toContain('restart')
    expect(s.sobras()).toEqual([])
  })

  it('si el Faro no arranca con el correo nuevo, vuelve a la configuración de antes y lo arranca con ella', () => {
    const s = servidor('arranque')
    const r = s.poner('abcdefghijklmnop', '--usuario', 'usuario.prueba@example.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('configuración de antes')
    expect(s.env_()).toBe(ANTES)
    expect(s.registro().match(/systemctl --user restart esme-faro/g)).toHaveLength(2)
    expect(s.sobras()).toEqual([])
  })

  it('si no arranca de ninguna manera, lo dice distinto (y deja la de antes)', () => {
    const s = servidor('siempre')
    const r = s.poner('abcdefghijklmnop', '--usuario', 'usuario.prueba@example.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('tampoco con la configuración de antes')
    expect(s.env_()).toBe(ANTES)
    expect(s.sobras()).toEqual([])
  })

  // Un Ctrl+C (INT), un ssh que se cae (HUP) o un kill (TERM) mientras el Faro arranca con la configuración nueva: sin
  // trap, faro.env se quedaba con la nueva a medio comprobar y la copia de antes, con la contraseña vieja, para siempre.
  for (const [senal, codigo] of [['INT', 130], ['TERM', 143], ['HUP', 129]] as const) {
    it(`una señal ${senal} mientras espera al Faro vuelve a la configuración de antes, lo reinicia con ella y no deja copias`, () => {
      const s = servidor(`senal:${senal}`)
      const r = s.poner('abcdefghijklmnop', '--usuario', 'usuario.prueba@example.com')
      expect(s.registro()).toContain(`señal ${senal}`)
      expect(r.codigo).toBe(codigo)
      expect(s.env_()).toBe(ANTES)
      expect(s.sobras()).toEqual([])
      expect(s.registro().match(/systemctl --user restart esme-faro/g)).toHaveLength(2)
      expect(r.salida).toContain('configuración de antes')
      expect(r.salida).not.toContain('Listo')
    })
  }

  it('una señal justo tras la copia de antes (sin el mv aún) no reinicia nada y no deja la copia', () => {
    const s = servidor(undefined, { cpSenal: 'faro.env.antes-correo' })
    const r = s.poner('abcdefghijklmnop', '--usuario', 'usuario.prueba@example.com')
    expect(s.registro()).toContain('señal tras copiar a faro.env.antes-correo')
    expect(r.codigo).toBe(143)
    expect(s.env_()).toBe(ANTES)
    expect(s.sobras()).toEqual([])
    expect(s.registro()).not.toContain('restart')
  })

  // Una segunda señal mientras ya está volviendo a la de antes no puede dejarlo a medias (faro.env con la nueva, y la
  // copia y el temporal en la carpeta): lo que queda por recoger no se corta.
  it('una segunda señal mientras vuelve a la de antes no corta la vuelta', () => {
    const s = servidor('senal:TERM', { cpSenal: '.faro.env.vuelta' })
    const r = s.poner('abcdefghijklmnop', '--usuario', 'usuario.prueba@example.com')
    expect(s.registro()).toContain('señal TERM')
    expect(s.registro()).toContain('señal tras copiar a .faro.env.vuelta')
    expect(r.codigo).toBe(143)
    expect(s.env_()).toBe(ANTES)
    expect(s.sobras()).toEqual([])
    expect(r.salida).toContain('configuración de antes')
  })

  // Por ssh sin terminal, que se caiga la conexión no manda HUP: el script se entera al escribir (SIGPIPE). Si es en el
  // «Listo» final, el Faro ya responde con la configuración nueva: se queda, y la copia de antes no.
  it('si el ssh se cae mientras el Faro arranca y este responde, queda la nueva y no queda la copia', async () => {
    const s = servidor('lento')
    const fin = await new Promise<{ codigo: number | null; senal: NodeJS.Signals | null }>((ok) => {
      const p = spawn('/bin/bash', [SCRIPT, '--usuario', 'usuario.prueba@example.com'], { env: s.env })
      let visto = ''
      p.stdout.on('data', (b) => {
        visto += b
        if (visto.includes('Reinicio el Faro')) p.stdout.destroy()
      })
      p.stderr.resume()
      p.stdin.end('abcdefghijklmnop\n')
      const tope = setTimeout(() => p.kill('SIGKILL'), 20_000)
      p.on('close', (codigo, senal) => { clearTimeout(tope); ok({ codigo, senal }) })
    })
    // Murió en el «Listo», por la tubería cerrada: es el caso que se quería ver, no otro fallo.
    expect(fin.senal).toBe('SIGPIPE')
    expect(s.registro().match(/systemctl --user restart esme-faro/g)).toHaveLength(1)
    expect(s.env_()).toContain('FARO_CORREO=smtp\n')
    expect(s.sobras()).toEqual([])
  }, 30_000)

  it.skipIf(!existsSync('/proc/self/mem'))('si no puede leer faro.env entero, no prueba ni escribe nada', () => {
    const s = servidor()
    rmSync(join(s.conf, 'faro.env'))
    symlinkSync('/proc/self/mem', join(s.conf, 'faro.env'))   // un fichero normal que grep no puede leer (EIO)
    const r = s.poner('abcdefghijklmnop', '--usuario', 'usuario.prueba@example.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('no he podido preparar')
    expect(s.registro()).toBe('')
    expect(s.sobras()).toEqual([])
  })

  // Una copia vieja que quedara de otra vez no puede servir de «configuración de antes»: si esta vez se corta durante la
  // prueba, faro.env se queda como está, no con lo que guardaba la copia vieja.
  it('con una copia vieja de otra vez, un corte durante la prueba no vuelve a ella', () => {
    const s = servidor('senal-en-prueba')
    const vieja = 'FARO_CORREO=smtp\nFARO_SMTP_URL=smtps://yo:CLAVE-VIEJA@smtp.gmail.com:465\n'
    writeFileSync(join(s.conf, 'faro.env.antes-correo'), vieja, { mode: 0o600 })
    const r = s.poner('abcdefghijklmnop', '--usuario', 'usuario.prueba@example.com')
    expect(s.registro()).toContain('señal en la prueba')
    expect(r.codigo).toBe(143)
    expect(s.env_()).toBe(ANTES)
    expect(s.sobras()).toEqual([])
    expect(s.registro()).not.toContain('restart')
  })

  it('con una copia vieja de otra vez, si la prueba no sale, la copia vieja tampoco se queda', () => {
    const s = servidor('prueba')
    writeFileSync(join(s.conf, 'faro.env.antes-correo'), 'FARO_SMTP_URL=smtps://yo:CLAVE-VIEJA@smtp.gmail.com:465\n', { mode: 0o600 })
    expect(s.poner('abcdefghijklmnop', '--usuario', 'usuario.prueba@example.com').codigo).toBe(1)
    expect(s.env_()).toBe(ANTES)
    expect(s.sobras()).toEqual([])
  })

  it('una copia faro.env.antes-correo de una vez que se cortó se borra: faro.env ya solo tiene lo probado', () => {
    const s = servidor()
    writeFileSync(join(s.conf, 'faro.env.antes-correo'), 'FARO_CORREO=smtp\nFARO_SMTP_URL=smtps://yo:CLAVE-VIEJA@smtp.gmail.com:465\n', { mode: 0o600 })
    writeFileSync(join(s.conf, '.faro.env.vuelta'), 'FARO_CORREO=smtp\nFARO_SMTP_URL=smtps://yo:CLAVE-VIEJA@smtp.gmail.com:465\n', { mode: 0o600 })
    const r = s.poner('abcdefghijklmnop', '--usuario', 'usuario.prueba@example.com')
    expect(r.codigo).toBe(0)
    expect(r.salida).toContain('antes-correo')
    expect(s.sobras()).toEqual([])
    expect(s.env_()).not.toContain('CLAVE-VIEJA')
    // Lo de antes es el faro.env de ahora, no la copia vieja.
    expect(s.visto('faro.env')).toBe(ANTES)
  })

  it('con una línea de órdenes del Faro de antes (que no sabe de FARO_ENV), no prueba nada ni toca faro.env', () => {
    const s = servidor(undefined, { envoltorioViejo: true })
    const r = s.poner('abcdefghijklmnop', '--usuario', 'usuario.prueba@example.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('en-tu-pc.sh')
    expect(s.env_()).toBe(ANTES)
    expect(s.registro()).toBe('')
    expect(s.sobras()).toEqual([])
  })

  it('sin contraseña, o con un valor que rompería faro.env, no toca nada', () => {
    const s = servidor()
    expect(s.poner(null, '--usuario', 'usuario.prueba@example.com').salida).toContain('no ha llegado la contraseña')
    expect(s.poner('x', '--usuario', 'operador"@gmail.com').codigo).toBe(1)
    for (const nombre of ['Es$me', 'Esme "Dev"', 'Esme <otro@ejemplo.com>', 'Es>me', 'Es\\me']) {
      expect(s.poner('x', '--usuario', 'usuario@example.com', '--nombre', nombre).codigo, nombre).toBe(1)
    }
    expect(s.poner('x', '--usuario', 'usuario@example.com', '--prueba', 'no-es-un-correo').codigo).toBe(1)
    expect(s.poner('x', '--usuario', 'usuario@example.com', '--puerto', '25').codigo).toBe(1)
    expect(s.poner('x', '--usuario', 'usuario@example.com', '--servidor', 'smtp.gmail.com;rm').codigo).toBe(1)
    expect(s.env_()).toBe(ANTES)
    expect(s.registro()).toBe('')
    expect(s.sobras()).toEqual([])
  })

  // El cinturón: url_cifrar ya deja solo caracteres seguros, pero si un día dejara pasar uno que systemd lee distinto
  // (una barra invertida), el script se niega antes de escribir. Se comprueba con una copia de url_cifrar estropeada.
  it('si la URL saliera con un carácter que systemd lee distinto, no escribe nada', () => {
    const s = servidor()
    const texto = readFileSync(SCRIPT, 'utf8')
    const sano = 'case "$c" in [A-Za-z0-9._~-])'
    expect(texto).toContain(sano)
    const roto = join(s.dir, 'poner-correo-roto.sh')
    writeFileSync(roto, texto.replace(sano, 'case "$c" in [A-Za-z0-9._~\\\\-])'))
    const r = s.ponerCon(roto, 'clave\\con-barra', '--usuario', 'usuario@example.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('systemd')
    expect(r.salida).not.toContain('clave')
    expect(s.env_()).toBe(ANTES)
    expect(s.registro()).toBe('')
    expect(s.sobras()).toEqual([])
    // Y la misma contraseña con el script sano sí vale: lo que para es el cinturón, no la barra.
    expect(s.poner('clave\\con-barra', '--usuario', 'usuario@example.com').codigo).toBe(0)
    expect(decodeURIComponent(urlDe(s.env_()).password)).toBe('clave\\con-barra')
  })

  // Lanzado a mano en una terminal del servidor: la contraseña se pide con un aviso y no se ve al escribirla. Se lanza
  // en una terminal de verdad (script) y la contraseña se escribe solo después de ver el aviso, que es cuando read ya
  // ha quitado el eco: escrita antes, la terminal la repetiría aunque el script lo hiciera bien.
  it.skipIf(!existsSync('/usr/bin/script'))('en una terminal pide la contraseña con un aviso y sin que se vea', async () => {
    const s = servidor()
    const clave = 'clave-tecleada-1234'
    const salida = await new Promise<{ codigo: number | null; texto: string }>((ok) => {
      const p = spawn('/usr/bin/script', ['-qec', `/bin/bash ${SCRIPT} --usuario usuario.prueba@example.com`, '/dev/null'], {
        env: { ...s.env, SHELL: '/bin/bash', TERM: 'dumb' },
      })
      let texto = '', escrita = false
      const tope = setTimeout(() => p.kill('SIGKILL'), 20_000)
      p.stdout.on('data', (b) => {
        texto += b
        if (!escrita && texto.includes('Contraseña')) {
          escrita = true
          setTimeout(() => p.stdin.write(`${clave}\n`), 300)
        }
      })
      p.stderr.on('data', (b) => { texto += b })
      p.on('close', (codigo) => { clearTimeout(tope); ok({ codigo, texto }) })
    })
    expect(salida.texto).toContain('Contraseña')
    expect(salida.texto).toContain('no se ve')
    expect(salida.texto).not.toContain(clave)
    expect(salida.codigo).toBe(0)
    expect(decodeURIComponent(urlDe(s.env_()).password)).toBe(clave)
  }, 30_000)
})

// El envoltorio esme-faro que escribe en-tu-pc.sh es lo que lanza poner-correo.sh. Se genera aquí con el mismo heredoc
// del script (bash lo expande igual que en la instalación) y se lanza contra un «node» fingido que dice qué le llega.
describe('el envoltorio esme-faro de en-tu-pc.sh', () => {
  const EN_TU_PC = fileURLToPath(new URL('../desplegar/en-tu-pc.sh', import.meta.url))

  function envoltorio() {
    const texto = readFileSync(EN_TU_PC, 'utf8')
    const ini = texto.indexOf('cat > "$BASE/bin/esme-faro" <<EOF\n')
    const fin = texto.indexOf('\nEOF\n', ini)
    expect(ini).toBeGreaterThan(0)
    const dir = mkdtempSync(join(tmpdir(), 'faro-envoltorio-'))
    carpetas.push(dir)
    const base = join(dir, 'base'), conf = join(dir, 'conf con espacio')
    mkdirSync(join(base, 'bin'), { recursive: true }); mkdirSync(conf)
    const node = join(dir, 'node')
    writeFileSync(node, '#!/bin/bash\nprintf \'%s\\n\' "args=$*" "FARO_CORREO=${FARO_CORREO:-}" "FARO_SMTP_URL=${FARO_SMTP_URL:-}" "FARO_REMITENTE=${FARO_REMITENTE:-}" "FARO_DATOS=${FARO_DATOS:-}"\n', { mode: 0o755 })
    const gen = spawnSync('/bin/bash', ['-c', texto.slice(ini, fin + 5)], {
      env: { PATH: '/usr/bin:/bin', BASE: base, CONF: conf, NODE: node, PUERTO: '8787' }, encoding: 'utf8',
    })
    expect(gen.status, gen.stderr).toBe(0)
    writeFileSync(join(conf, 'faro.env'), 'FARO_CORREO=consola\nFARO_REMITENTE="Esme <viejo@ejemplo.com>"\n', { mode: 0o600 })
    const lanzar = (extra: Record<string, string>, ...args: string[]) => {
      const r = spawnSync('/bin/bash', [join(base, 'bin', 'esme-faro'), ...args], { env: { PATH: '/usr/bin:/bin', ...extra }, encoding: 'utf8' })
      return { codigo: r.status, salida: `${r.stdout}${r.stderr}` }
    }
    return { dir, conf, lanzar }
  }

  it('sin FARO_ENV lee faro.env, como siempre', () => {
    const e = envoltorio()
    const r = e.lanzar({}, 'probar-correo', '--correo', 'usuario@ejemplo.com')
    expect(r.codigo).toBe(0)
    expect(r.salida).toContain('FARO_CORREO=consola\n')
    expect(r.salida).toContain('FARO_REMITENTE=Esme <viejo@ejemplo.com>\n')
    expect(r.salida).toContain('args=--disable-warning=ExperimentalWarning')
    expect(r.salida).toContain('probar-correo --correo usuario@ejemplo.com')
  })

  it('con FARO_ENV lee ese fichero en lugar de faro.env (sin ejecutar nada de él)', () => {
    const e = envoltorio()
    const otro = join(e.dir, '.faro.env.nuevo')
    writeFileSync(otro, [
      'FARO_CORREO=smtp',
      'FARO_SMTP_URL=smtps://yo%40gmail.com:p%23ss@smtp.gmail.com:465',
      'FARO_REMITENTE="Esme <yo@gmail.com>"',
      '',
    ].join('\n'), { mode: 0o600 })
    const r = e.lanzar({ FARO_ENV: otro }, 'probar-correo', '--correo', 'usuario@ejemplo.com')
    expect(r.codigo).toBe(0)
    expect(r.salida).toContain('FARO_CORREO=smtp\n')
    expect(r.salida).toContain('FARO_SMTP_URL=smtps://yo%40gmail.com:p%23ss@smtp.gmail.com:465\n')
    expect(r.salida).toContain('FARO_REMITENTE=Esme <yo@gmail.com>\n')
    expect(r.salida).not.toContain('consola')
    // Un FARO_ENV vacío es como no ponerlo.
    expect(e.lanzar({ FARO_ENV: '' }, 'comprobar').salida).toContain('FARO_CORREO=consola\n')
  })

  it('con un FARO_ENV que no se puede leer, no sigue con una configuración vacía', () => {
    const e = envoltorio()
    const r = e.lanzar({ FARO_ENV: join(e.dir, 'no-existe.env') }, 'probar-correo', '--correo', 'usuario@ejemplo.com')
    expect(r.codigo).not.toBe(0)
    expect(r.salida).not.toContain('args=')
    expect(r.salida).toContain('no-existe.env')
  })
})
