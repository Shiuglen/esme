// Volver a desplegar sin romper lo que funciona (desplegar/desplegar.sh, y la puerta de Caddy de la mente de equipo,
// scripts/equipo/desplegar.sh, que hace lo mismo):
// - la configuración nueva y la puerta de Caddy se comprueban antes de tocar nada: si no valen, el Faro que está en
//   marcha sigue como estaba, con su código, su configuración y su puerta;
// - si el Faro nuevo no responde, vuelven el código y la configuración de antes, y se dice si el de antes responde;
// - si Caddy no toma la puerta, vuelven el Caddyfile y la puerta de antes (o ninguna, si no había): una puerta rota que
//   se queda importada tumba a Caddy entero (todos sus sitios) en su siguiente arranque.
// Se corre el trozo que el script manda al servidor (REMOTO), tal cual, con las rutas del sistema en una carpeta
// temporal y sudo, systemctl, systemd-run, npm y caddy de mentira. El Faro arranca de verdad y su salud se mira con curl.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const FARO = fileURLToPath(new URL('..', import.meta.url))
const DESPLEGAR_FARO = join(FARO, 'desplegar', 'desplegar.sh')
const DESPLEGAR_EQUIPO = fileURLToPath(new URL('../../scripts/equipo/desplegar.sh', import.meta.url))

const carpetas: string[] = []
const servidores: string[] = []
afterEach(() => {
  // El Faro de cada prueba se para al acabarla (con todo su grupo de procesos).
  for (const raiz of servidores.splice(0)) {
    const pgid = Number(existsSync(join(raiz, 'faro.pgid')) ? readFileSync(join(raiz, 'faro.pgid'), 'utf8') : 0)
    if (pgid) try { process.kill(-pgid, 'SIGKILL') } catch { /* ya no estaba */ }
  }
})
afterAll(() => { for (const d of carpetas) rmSync(d, { recursive: true, force: true }) })

const puertoLibre = () => new Promise<number>((ok) => {
  const s = createServer()
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)) })
})
const responde = (puerto: number) => fetch(`http://127.0.0.1:${puerto}/salud`).then((r) => r.ok, () => false)

/** Las órdenes de mentira que tienen los dos servidores. Lo que no está aquí es la orden de verdad. */
const COMUNES: Record<string, string> = {
  // sudo: sin sus opciones (-n, -u <usuario>) y con las variables que se le pasen delante de la orden.
  sudo: `while [ $# -gt 0 ]; do case "$1" in -n) shift ;; -u) shift 2 ;; *=*) export "$1"; shift ;; *) break ;; esac; done
exec "$@"`,
  // install: sin -o ni -g (los usuarios del servidor no existen aquí).
  install: `a=(); while [ $# -gt 0 ]; do case "$1" in -o|-g) shift 2 ;; *) a+=("$1"); shift ;; esac; done
exec /usr/bin/install "\${a[@]}"`,
  id: 'exit 0',
  sleep: 'exec /bin/sleep 0.2',
  journalctl: '[ -f "$T/faro.log" ] && tail -n 5 "$T/faro.log"; exit 0',
  // caddy validate con dos reglas de Caddy: lo que se importa tiene que existir, y una dirección no puede estar en dos
  // bloques («ambiguous site definition», caddyconfig/httpcaddyfile/httptype.go). Con CADDY_FALLA=<ruta>, esa
  // configuración no vale (para probar qué pasa si Caddy no toma algo que ya se comprobó).
  caddy: `[ "$1" = validate ] || exit 0
cfg="$3"; echo "$cfg" >> "$T/caddy.log"
[ -n "\${CADDY_FALLA:-}" ] && [ "$cfg" = "$CADDY_FALLA" ] && { echo "Error: fingido" >&2; exit 1; }
todo=""
while IFS= read -r l; do
  if [[ "$l" =~ ^[[:space:]]*import[[:space:]]+([^[:space:]]+) ]]; then
    f="\${BASH_REMATCH[1]}"; [[ "$f" = /* ]] || f="$(dirname "$cfg")/$f"
    [ -f "$f" ] || { echo "Error: adapting config using caddyfile: File to import not found: $f" >&2; exit 1; }
    todo+="$(cat "$f")"$'\\n'
  else todo+="$l"$'\\n'; fi
done < "$cfg"
dup="$(printf '%s' "$todo" | grep -E '^[^[:space:]#][^[:space:]]* \\{$' | sort | uniq -d | head -1)"
[ -z "$dup" ] || { echo "Error: adapting config using caddyfile: ambiguous site definition: \${dup% \\{}" >&2; exit 1; }
echo "Valid configuration"`,
}

/** Un servidor de mentira: una carpeta con las rutas del sistema dentro y las órdenes de mentira en bin/. */
function servidor(ordenes: Record<string, string>, o: { caddyfile?: string } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'faro-servidor-'))
  carpetas.push(raiz)
  servidores.push(raiz)
  mkdirSync(join(raiz, 'bin'))
  for (const [nombre, cuerpo] of Object.entries(ordenes)) writeFileSync(join(raiz, 'bin', nombre), `#!/bin/bash\n${cuerpo}\n`, { mode: 0o755 })
  for (const d of ['etc/systemd/system', 'usr/local/bin', 'tmp']) mkdirSync(join(raiz, d), { recursive: true })
  if (o.caddyfile !== undefined) {
    mkdirSync(join(raiz, 'etc/caddy'), { recursive: true })
    writeFileSync(join(raiz, 'etc/caddy/Caddyfile'), o.caddyfile)
  }
  return raiz
}

/** El trozo que el script manda al servidor (el heredoc REMOTO), con las rutas del sistema llevadas a `raiz`. */
function remoto(script: string, raiz: string, rutas: string[]) {
  const m = readFileSync(script, 'utf8').match(/<<'REMOTO'\n([\s\S]*?)\nREMOTO\n/)
  expect(m, `${script} ya no manda el trozo REMOTO como antes`).not.toBeNull()
  return rutas.reduce((s, r) => s.replaceAll(r, `${raiz}${r}`), m![1])
}

/** Lo corre como ssh: por la entrada de un bash -s, con las variables que le pasa el script. */
function correr(raiz: string, trozo: string, env: Record<string, string>) {
  const r = spawnSync('/bin/bash', ['-s'], {
    input: trozo, encoding: 'utf8', timeout: 120_000,
    env: { PATH: `${join(raiz, 'bin')}:/usr/bin:/bin`, T: raiz, ...env },
  })
  return { codigo: r.status, salida: `${r.stdout}${r.stderr}` }
}

const leer = (ruta: string) => (existsSync(ruta) ? readFileSync(ruta, 'utf8') : null)
const reinicios = (raiz: string) => (leer(join(raiz, 'systemctl.log')) ?? '').split('\n').filter((l) => l === 'restart esme-faro').length

describe('volver a desplegar el Faro', () => {
  let tarball: string
  /** El paquete de un Faro de mañana, más estricto: ya no acepta FARO_NOMBRE. */
  let tarballEstricto: string
  beforeAll(() => {
    // El paquete que sube el script, con la misma lista de ficheros.
    const lista = readFileSync(DESPLEGAR_FARO, 'utf8').match(/tar -C "\$FARO" -czf "\$PAQ\/faro\.tar\.gz" ([^\n]+)/)
    expect(lista, 'desplegar.sh ya no empaqueta el Faro como antes').not.toBeNull()
    const ficheros = lista![1].trim().split(/\s+/)
    const dir = mkdtempSync(join(tmpdir(), 'faro-paquete-'))
    carpetas.push(dir)
    const empaquetar = (desde: string, tar: string) => {
      const r = spawnSync('tar', ['-C', desde, '-czf', tar, ...ficheros], { encoding: 'utf8' })
      expect(r.status, r.stderr).toBe(0)
      return tar
    }
    tarball = empaquetar(FARO, join(dir, 'faro.tar.gz'))
    const manana = join(dir, 'manana')
    for (const f of ficheros) cpSync(join(FARO, f), join(manana, f), { recursive: true })
    const config = join(manana, 'src/config.ts')
    const firma = 'export function leerConfig(env: Record<string, string | undefined>): Config {\n'
    expect(readFileSync(config, 'utf8')).toContain(firma)
    writeFileSync(config, readFileSync(config, 'utf8').replace(firma, `${firma}  if (env.FARO_NOMBRE) throw new Error('FARO_NOMBRE ya no se usa.')\n`))
    tarballEstricto = empaquetar(manana, join(dir, 'faro-manana.tar.gz'))
  })

  const RUTAS = ['/tmp/esme-faro-subida', '/opt/esme-faro', '/srv/esme-faro', '/etc/esme-faro', '/etc/systemd/system', '/var/backups/esme-faro', '/usr/local/bin/esme-faro', '/etc/caddy']
  const ORDENES: Record<string, string> = {
    ...COMUNES,
    npm: `ln -s ${join(FARO, 'node_modules')} node_modules`,
    // curl: lo que baja de nodejs.org es el paquete de NODE_FALSO (sin él, la descarga falla); lo demás, el de verdad.
    curl: `case "$*" in *nodejs.org*)
  [ -n "\${NODE_FALSO:-}" ] || { echo "curl: (22) fingido" >&2; exit 22; }
  while [ $# -gt 0 ]; do [ "$1" = -o ] && exec cp "$NODE_FALSO" "$2"; shift; done; exit 22 ;;
esac
exec /usr/bin/curl "$@"`,
    // systemctl: restart esme-faro arranca la unidad escrita como systemd (Environment, y EnvironmentFile encima), en su
    // propio grupo de procesos, después de parar la de antes.
    systemctl: `echo "$*" >> "$T/systemctl.log"
case "$1 $2" in
  "restart esme-faro")
    if [ -s "$T/faro.pgid" ]; then
      g="$(cat "$T/faro.pgid")"; kill -TERM -- "-$g" 2>/dev/null
      for i in $(seq 50); do kill -0 -- "-$g" 2>/dev/null || break; /bin/sleep 0.1; done
      kill -KILL -- "-$g" 2>/dev/null; rm -f "$T/faro.pgid"
    fi
    U="$T/etc/systemd/system/esme-faro.service"
    ENVF="$(sed -n 's/^EnvironmentFile=//p' "$U")"; ENVL="$(sed -n 's/^Environment=//p' "$U")"; EXEC="$(sed -n 's/^ExecStart=//p' "$U")"
    setsid env -i PATH=/usr/bin:/bin bash -c 'echo $$ > "$4"; for v in $1; do export "$v"; done; set -a; . "$2"; set +a; exec $3' _ "$ENVL" "$ENVF" "$EXEC" "$T/faro.pgid" </dev/null >>"$T/faro.log" 2>&1 &
    for i in $(seq 100); do [ -s "$T/faro.pgid" ] && break; /bin/sleep 0.02; done ;;
  "is-active esme-faro") echo active ;;
esac
exit 0`,
    // systemd-run --pipe --wait: la orden, en el acto, con el entorno de sus propiedades (EnvironmentFile pisa a
    // Environment, como en systemd).
    'systemd-run': `envf=; envl=
while [ $# -gt 0 ]; do
  case "$1" in -p|--property) p="$2"; shift 2 ;; --property=*) p="\${1#*=}"; shift ;; -*) shift; continue ;; *) break ;; esac
  case "$p" in EnvironmentFile=*) envf="\${p#*=}" ;; Environment=*) envl="\${p#*=}" ;; esac
done
echo "$envf" >> "$T/systemd-run.log"
exec env -i PATH=/usr/bin:/bin bash -c 'for v in $1; do export "$v"; done; set -a; . "$2"; set +a; shift 2; exec "$@"' _ "$envl" "$envf" "$@"`,
  }

  /** Un servidor con el Node del Faro ya puesto (el de las pruebas, que dice ser el que pide el script). */
  function servidorFaro(o: { caddyfile?: string } = {}) {
    const raiz = servidor(ORDENES, o)
    mkdirSync(join(raiz, 'opt/esme-faro/node/bin'), { recursive: true })
    writeFileSync(join(raiz, 'opt/esme-faro/node/bin/node'), `#!/bin/bash\n[ "$1" = --version ] && { echo v24.22.2; exit 0; }\nexec ${process.execPath} "$@"\n`, { mode: 0o755 })
    return raiz
  }

  /** Un Node «de mañana» como lo da nodejs.org (un .tar.xz con su carpeta), que dice ser la v26.0.0 y corre con el de
   *  las pruebas. Devuelve lo que hay que pasar al despliegue para que lo baje y lo dé por bueno. */
  function nodeNuevo(raiz: string) {
    const dir = join(raiz, 'node-v26.0.0-linux-x64')
    mkdirSync(join(dir, 'bin'), { recursive: true })
    writeFileSync(join(dir, 'bin/node'), `#!/bin/bash\n[ "$1" = --version ] && { echo v26.0.0; exit 0; }\nexec ${process.execPath} "$@"\n`, { mode: 0o755 })
    const tar = join(raiz, 'node-falso.tar.xz')
    expect(spawnSync('tar', ['-C', raiz, '-cJf', tar, 'node-v26.0.0-linux-x64']).status).toBe(0)
    const sha = createHash('sha256').update(readFileSync(tar)).digest('hex')
    return { NODE_VERSION: '26.0.0', NODE_SHA_X64: sha, NODE_SHA_ARM64: sha, NODE_FALSO: tar }
  }
  const versionDeNode = (raiz: string) => spawnSync(join(raiz, 'opt/esme-faro/node/bin/node'), ['--version'], { encoding: 'utf8' }).stdout.trim()

  /** Un despliegue: lo que sube el script (el paquete y, si se pasa, faro.env) y el trozo REMOTO. */
  function desplegar(raiz: string, puerto: number, o: { env?: string; extra?: Record<string, string>; paquete?: string } = {}) {
    const subida = join(raiz, 'tmp/esme-faro-subida')
    rmSync(subida, { recursive: true, force: true })
    mkdirSync(subida, { mode: 0o700 })
    writeFileSync(join(subida, 'faro.tar.gz'), readFileSync(o.paquete ?? tarball))
    if (o.env !== undefined) writeFileSync(join(subida, 'faro.env'), o.env, { mode: 0o600 })
    return correr(raiz, remoto(DESPLEGAR_FARO, raiz, RUTAS), { NODE_VERSION: '24.22.2', NODE_SHA_X64: 'x', NODE_SHA_ARM64: 'x', PUERTO: String(puerto), ...o.extra })
  }

  const env = (dominio: string, ...mas: string[]) => [`FARO_URL=https://${dominio}`, 'FARO_CORREO=consola', 'FARO_NOMBRE=Esme', ...mas, ''].join('\n')
  const BUENO = env('faro.ejemplo.com')

  describe('una configuración que no vale', () => {
    it('el Faro nuevo no la acepta: no se reinicia nada y el Faro sigue con la de antes', async () => {
      const raiz = servidorFaro(), puerto = await puertoLibre()
      const primero = desplegar(raiz, puerto, { env: BUENO })
      expect(primero.codigo, primero.salida).toBe(0)
      expect(await responde(puerto)).toBe(true)
      const pgid = leer(join(raiz, 'faro.pgid'))

      // Al comprar el dominio se pone FARO_RP_ID, con una errata: el Faro no arrancaría con ella.
      const r = desplegar(raiz, puerto, { env: env('faro.ejemplo.com', 'FARO_RP_ID=otro-dominio.com') })
      expect(r.codigo, r.salida).toBe(1)
      expect(r.salida).toMatch(/La configuración no vale: FARO_RP_ID/)
      expect(r.salida).toMatch(/no se ha tocado nada/)
      expect(await responde(puerto)).toBe(true)
      expect(reinicios(raiz)).toBe(1)
      expect(leer(join(raiz, 'faro.pgid'))).toBe(pgid)
      expect(leer(join(raiz, 'etc/esme-faro/faro.env'))).toBe(BUENO)
      expect(readdirSync(join(raiz, 'etc/esme-faro'))).toEqual(['faro.env'])
      expect(readdirSync(join(raiz, 'opt/esme-faro')).sort()).toEqual(['app', 'node'])
    }, 90_000)

    it('la comprueba el código nuevo, también sin subir otra: un Faro nuevo que ya no acepta la de ahora no se pone', async () => {
      const raiz = servidorFaro(), puerto = await puertoLibre()
      // Con comillas y espacios, como la lee systemd (EnvironmentFile): vale tal cual.
      const conComillas = env('faro.ejemplo.com').replace('FARO_URL=https://faro.ejemplo.com', 'FARO_URL="https://faro.ejemplo.com"').replace('FARO_NOMBRE=Esme', "FARO_NOMBRE='Esme de casa'")
      const primero = desplegar(raiz, puerto, { env: conComillas })
      expect(primero.codigo, primero.salida).toBe(0)
      const pgid = leer(join(raiz, 'faro.pgid'))
      const r = desplegar(raiz, puerto, { paquete: tarballEstricto })
      expect(r.codigo, r.salida).toBe(1)
      expect(r.salida).toMatch(/La configuración no vale: FARO_NOMBRE ya no se usa/)
      expect(r.salida).toMatch(/no se ha tocado nada/)
      expect(reinicios(raiz)).toBe(1)
      expect(leer(join(raiz, 'faro.pgid'))).toBe(pgid)
      expect(leer(join(raiz, 'opt/esme-faro/app/src/config.ts'))).not.toContain('ya no se usa')
      expect(leer(join(raiz, 'etc/esme-faro/faro.env'))).toBe(conComillas)
      expect(await responde(puerto)).toBe(true)
    }, 90_000)
  })

  describe('si la descarga de Node falla', () => {
    it('lo subido (faro.env lleva secretos) no se queda en el servidor', async () => {
      const raiz = servidorFaro(), puerto = await puertoLibre()
      const r = desplegar(raiz, puerto, { env: BUENO, extra: { NODE_VERSION: '26.0.0' } })
      expect(r.codigo, r.salida).not.toBe(0)
      expect(r.salida).toMatch(/curl: \(22\)/)
      expect(existsSync(join(raiz, 'tmp/esme-faro-subida'))).toBe(false)
    }, 90_000)
  })

  describe('con un Node nuevo', () => {
    it('si la configuración no vale, el Node de antes sigue en su sitio: no se ha tocado nada', async () => {
      const raiz = servidorFaro(), puerto = await puertoLibre()
      expect(desplegar(raiz, puerto, { env: BUENO }).codigo).toBe(0)
      const r = desplegar(raiz, puerto, { env: env('faro.ejemplo.com', 'FARO_RP_ID=otro-dominio.com'), extra: nodeNuevo(raiz) })
      expect(r.codigo, r.salida).toBe(1)
      expect(r.salida).toMatch(/no se ha tocado nada/)
      expect(versionDeNode(raiz)).toBe('v24.22.2')
      expect(readdirSync(join(raiz, 'opt/esme-faro')).sort()).toEqual(['app', 'node'])
      expect(await responde(puerto)).toBe(true)
    }, 90_000)

    it('la configuración la comprueba el Node nuevo, no el de antes', async () => {
      const raiz = servidorFaro(), puerto = await puertoLibre()
      expect(desplegar(raiz, puerto, { env: BUENO }).codigo).toBe(0)
      const nuevo = nodeNuevo(raiz)
      // Un Node de mañana que no arranca este Faro: la comprobación lo tiene que ver antes de cambiar nada.
      writeFileSync(join(raiz, 'node-v26.0.0-linux-x64/bin/node'), '#!/bin/bash\n[ "$1" = --version ] && { echo v26.0.0; exit 0; }\necho "node:sqlite ya no existe" >&2; exit 1\n', { mode: 0o755 })
      expect(spawnSync('tar', ['-C', raiz, '-cJf', nuevo.NODE_FALSO, 'node-v26.0.0-linux-x64']).status).toBe(0)
      const sha = createHash('sha256').update(readFileSync(nuevo.NODE_FALSO)).digest('hex')
      const r = desplegar(raiz, puerto, { env: BUENO, extra: { ...nuevo, NODE_SHA_X64: sha, NODE_SHA_ARM64: sha } })
      expect(r.codigo, r.salida).toBe(1)
      expect(r.salida).toMatch(/node:sqlite ya no existe/)
      expect(r.salida).toMatch(/no se ha tocado nada/)
      expect(versionDeNode(raiz)).toBe('v24.22.2')
      expect(reinicios(raiz)).toBe(1)
      expect(await responde(puerto)).toBe(true)
    }, 90_000)

    it('si el Faro nuevo no responde, vuelve también el Node de antes', async () => {
      const raiz = servidorFaro(), puerto = await puertoLibre()
      expect(desplegar(raiz, puerto, { env: BUENO }).codigo).toBe(0)
      const r = desplegar(raiz, puerto, { env: env('faro.ejemplo.com', 'FARO_HOST=192.0.2.1'), extra: nodeNuevo(raiz) })
      expect(r.codigo, r.salida).toBe(1)
      expect(r.salida).toMatch(/el Faro de antes vuelve a responder/)
      expect(versionDeNode(raiz)).toBe('v24.22.2')
      expect(readdirSync(join(raiz, 'opt/esme-faro')).sort()).toEqual(['app', 'node'])
      expect(await responde(puerto)).toBe(true)
    }, 90_000)

    it('si todo va bien, se queda el Node nuevo', async () => {
      const raiz = servidorFaro(), puerto = await puertoLibre()
      expect(desplegar(raiz, puerto, { env: BUENO }).codigo).toBe(0)
      const r = desplegar(raiz, puerto, { extra: nodeNuevo(raiz) })
      expect(r.codigo, r.salida).toBe(0)
      expect(versionDeNode(raiz)).toBe('v26.0.0')
      expect(existsSync(join(raiz, 'opt/esme-faro/node.nuevo'))).toBe(false)
      expect(await responde(puerto)).toBe(true)
    }, 90_000)
  })

  describe('si el Faro nuevo no responde', () => {
    it('vuelven el código y la configuración de antes, y dice que el de antes responde', async () => {
      const raiz = servidorFaro(), puerto = await puertoLibre()
      expect(desplegar(raiz, puerto, { env: BUENO }).codigo).toBe(0)
      // Una configuración que el Faro acepta pero con la que no puede escuchar (una dirección que no es de la máquina).
      const r = desplegar(raiz, puerto, { env: env('faro.ejemplo.com', 'FARO_HOST=192.0.2.1') })
      expect(r.codigo, r.salida).toBe(1)
      expect(r.salida).toMatch(/vuelvo al código y a la configuración de antes/)
      expect(r.salida).toMatch(/el Faro de antes vuelve a responder/)
      expect(await responde(puerto)).toBe(true)
      expect(leer(join(raiz, 'etc/esme-faro/faro.env'))).toBe(BUENO)
    }, 90_000)

    it('con el puerto cambiado, mira el Faro de antes en su puerto, no en el nuevo', async () => {
      const raiz = servidorFaro(), antes = await puertoLibre(), nuevo = await puertoLibre()
      expect(desplegar(raiz, antes, { env: BUENO }).codigo).toBe(0)
      const r = desplegar(raiz, nuevo, { env: env('faro.ejemplo.com', 'FARO_HOST=192.0.2.1') })
      expect(r.codigo, r.salida).toBe(1)
      expect(r.salida).toMatch(/el Faro de antes vuelve a responder/)
      expect(r.salida).not.toMatch(/tampoco responde/)
      expect(await responde(antes)).toBe(true)
    }, 90_000)
  })

  describe('la puerta de Caddy', () => {
    const OTRA_WEB = 'otra.ejemplo.com {\n\trespond "otra"\n}\n'
    const importa = (raiz: string) => `import ${raiz}/etc/caddy/esme-faro.caddy`
    /** ¿Arrancaría Caddy con lo que hay en el disco (un reinicio, el de la máquina)? */
    const caddyArranca = (raiz: string) => correr(raiz, `caddy validate --config ${raiz}/etc/caddy/Caddyfile --adapter caddyfile`, {})

    it('una que choca con otro sitio no se pone y no se toca nada: ni el Faro ni Caddy', async () => {
      const raiz = servidorFaro({ caddyfile: OTRA_WEB }), puerto = await puertoLibre()
      const primero = desplegar(raiz, puerto, { env: BUENO })
      expect(primero.codigo, primero.salida).toBe(0)
      const caddyfile = leer(join(raiz, 'etc/caddy/Caddyfile'))!
      const puerta = leer(join(raiz, 'etc/caddy/esme-faro.caddy'))!
      expect(caddyfile).toBe(`${OTRA_WEB}${importa(raiz)}\n`)
      expect(puerta).toMatch(/^faro\.ejemplo\.com \{/)
      const pgid = leer(join(raiz, 'faro.pgid'))

      // El dominio nuevo ya lo sirve otro bloque del Caddyfile.
      const r = desplegar(raiz, puerto, { env: env('otra.ejemplo.com') })
      expect(r.codigo, r.salida).toBe(1)
      expect(r.salida).toMatch(/Caddy no aceptaría la puerta de otra\.ejemplo\.com/)
      expect(r.salida).toMatch(/ambiguous site definition: otra\.ejemplo\.com/)
      expect(leer(join(raiz, 'etc/caddy/Caddyfile'))).toBe(caddyfile)
      expect(leer(join(raiz, 'etc/caddy/esme-faro.caddy'))).toBe(puerta)
      expect(readdirSync(join(raiz, 'etc/caddy')).sort()).toEqual(['Caddyfile', 'Caddyfile.antes-de-esme-faro', 'esme-faro.caddy'])
      expect(caddyArranca(raiz).codigo).toBe(0)
      expect(leer(join(raiz, 'etc/esme-faro/faro.env'))).toBe(BUENO)
      expect(reinicios(raiz)).toBe(1)
      expect(leer(join(raiz, 'faro.pgid'))).toBe(pgid)
      expect(await responde(puerto)).toBe(true)

      // Y otra vez con el bueno: todo en su sitio, el import una sola vez y el Caddyfile de antes de Esme intacto.
      expect(desplegar(raiz, puerto, { env: BUENO }).codigo).toBe(0)
      expect(leer(join(raiz, 'etc/caddy/Caddyfile'))).toBe(caddyfile)
      expect(leer(join(raiz, 'etc/caddy/Caddyfile.antes-de-esme-faro'))).toBe(OTRA_WEB)
    }, 90_000)

    it('si Caddy no la toma al ponerla, vuelven el Caddyfile y la puerta de antes', async () => {
      const raiz = servidorFaro({ caddyfile: OTRA_WEB }), puerto = await puertoLibre()
      expect(desplegar(raiz, puerto, { env: BUENO }).codigo).toBe(0)
      const caddyfile = leer(join(raiz, 'etc/caddy/Caddyfile'))
      const puerta = leer(join(raiz, 'etc/caddy/esme-faro.caddy'))
      const r = desplegar(raiz, puerto, { env: env('faro2.ejemplo.com'), extra: { CADDY_FALLA: join(raiz, 'etc/caddy/Caddyfile') } })
      expect(r.codigo, r.salida).toBe(1)
      expect(r.salida).toMatch(/Caddy no aceptó la puerta/)
      expect(leer(join(raiz, 'etc/caddy/Caddyfile'))).toBe(caddyfile)
      expect(leer(join(raiz, 'etc/caddy/esme-faro.caddy'))).toBe(puerta)
      expect(caddyArranca(raiz).codigo).toBe(0)
    }, 90_000)

    it('la primera vez, si Caddy no la toma, no deja ni la puerta ni el import', async () => {
      const raiz = servidorFaro({ caddyfile: OTRA_WEB }), puerto = await puertoLibre()
      const r = desplegar(raiz, puerto, { env: BUENO, extra: { CADDY_FALLA: join(raiz, 'etc/caddy/Caddyfile') } })
      expect(r.codigo, r.salida).toBe(1)
      expect(leer(join(raiz, 'etc/caddy/Caddyfile'))).toBe(OTRA_WEB)
      expect(existsSync(join(raiz, 'etc/caddy/esme-faro.caddy'))).toBe(false)
    }, 90_000)
  })
})

describe('volver a desplegar la mente de equipo: su puerta de Caddy', () => {
  const RUTAS = ['/tmp/esme-equipo-subida', '/opt/esme-equipo', '/srv/esme-equipo', '/etc/systemd/system', '/etc/caddy']
  const ORDENES: Record<string, string> = {
    ...COMUNES, uv: 'exit 0', chown: 'exit 0', curl: 'exit 0',
    // Cada vez que la mente arranca, qué host acepta (lo que la unidad le dice con --host-permitido).
    systemctl: `echo "$*" >> "$T/systemctl.log"; [ "$1" = is-active ] && echo active
[ "$1 $2" = "restart esme-equipo" ] && sed -n 's/.*--host-permitido //p' "$T/etc/systemd/system/esme-equipo.service" >> "$T/mente.log"
exit 0`,
  }
  const OTRA_WEB = 'otra.ejemplo.com {\n\trespond "otra"\n}\n'
  const hostsDeLaMente = (raiz: string) => (leer(join(raiz, 'mente.log')) ?? '').trim().split('\n')

  function desplegarEquipo(raiz: string, escucha: string, extra: Record<string, string> = {}) {
    const subida = join(raiz, 'tmp/esme-equipo-subida')
    mkdirSync(subida, { recursive: true })
    expect(spawnSync('tar', ['-czf', join(subida, 'esme.tar.gz'), '-T', '/dev/null']).status).toBe(0)
    mkdirSync(join(raiz, 'opt/esme-equipo/venv/bin'), { recursive: true })
    writeFileSync(join(raiz, 'opt/esme-equipo/venv/bin/daimon'), '#!/bin/bash\nexit 0\n', { mode: 0o755 })
    const cfg = Buffer.from(JSON.stringify({ equipo_nombre: 'Esme', equipo_url: `https://${escucha}` })).toString('base64')
    return correr(raiz, remoto(DESPLEGAR_EQUIPO, raiz, RUTAS), { CFG64: cfg, ESCUCHA: escucha, PERMITIDO: escucha, ...extra })
  }

  it('una que choca con otro sitio no se pone: ni la mente se reinicia ni Caddy se toca', () => {
    const raiz = servidor(ORDENES, { caddyfile: OTRA_WEB })
    const primero = desplegarEquipo(raiz, 'equipo.ejemplo.com')
    expect(primero.codigo, primero.salida).toBe(0)
    const caddyfile = leer(join(raiz, 'etc/caddy/Caddyfile'))!
    const puerta = leer(join(raiz, 'etc/caddy/esme-equipo.caddy'))!
    expect(caddyfile).toBe(`${OTRA_WEB}import ${raiz}/etc/caddy/esme-equipo.caddy\n`)
    expect(puerta).toMatch(/^equipo\.ejemplo\.com \{/)
    const reiniciosAntes = (leer(join(raiz, 'systemctl.log')) ?? '').match(/restart esme-equipo/g)!.length

    const r = desplegarEquipo(raiz, 'otra.ejemplo.com')
    expect(r.codigo, r.salida).toBe(1)
    expect(r.salida).toMatch(/Caddy no aceptaría la puerta de otra\.ejemplo\.com/)
    expect(r.salida).toMatch(/ambiguous site definition/)
    expect(leer(join(raiz, 'etc/caddy/Caddyfile'))).toBe(caddyfile)
    expect(leer(join(raiz, 'etc/caddy/esme-equipo.caddy'))).toBe(puerta)
    expect(readdirSync(join(raiz, 'etc/caddy')).sort()).toEqual(['Caddyfile', 'Caddyfile.antes-de-esme-equipo', 'esme-equipo.caddy'])
    expect(correr(raiz, `caddy validate --config ${raiz}/etc/caddy/Caddyfile --adapter caddyfile`, {}).codigo).toBe(0)
    expect((leer(join(raiz, 'systemctl.log')) ?? '').match(/restart esme-equipo/g)!.length).toBe(reiniciosAntes)
  })

  it('si Caddy no la toma al ponerla, vuelven el Caddyfile, la puerta y el host que acepta la mente', () => {
    const raiz = servidor(ORDENES, { caddyfile: OTRA_WEB })
    expect(desplegarEquipo(raiz, 'equipo.ejemplo.com').codigo).toBe(0)
    const caddyfile = leer(join(raiz, 'etc/caddy/Caddyfile'))
    const puerta = leer(join(raiz, 'etc/caddy/esme-equipo.caddy'))
    const unidad = leer(join(raiz, 'etc/systemd/system/esme-equipo.service'))
    const r = desplegarEquipo(raiz, 'equipo2.ejemplo.com', { CADDY_FALLA: join(raiz, 'etc/caddy/Caddyfile') })
    expect(r.codigo, r.salida).toBe(1)
    expect(r.salida).toMatch(/Caddy no aceptó la puerta/)
    expect(leer(join(raiz, 'etc/caddy/Caddyfile'))).toBe(caddyfile)
    expect(leer(join(raiz, 'etc/caddy/esme-equipo.caddy'))).toBe(puerta)
    // La mente se reinició con el host nuevo antes de tocar Caddy: vuelve a arrancar con el de antes, el de la puerta
    // que ha vuelto (si no, 403 «host no permitido» para todos).
    expect(leer(join(raiz, 'etc/systemd/system/esme-equipo.service'))).toBe(unidad)
    expect(hostsDeLaMente(raiz)).toEqual(['equipo.ejemplo.com', 'equipo2.ejemplo.com', 'equipo.ejemplo.com'])
    expect(readdirSync(join(raiz, 'etc/caddy')).sort()).toEqual(['Caddyfile', 'Caddyfile.antes-de-esme-equipo', 'esme-equipo.caddy'])
  })
})
