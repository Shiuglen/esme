// desplegar/desde-tu-pc.sh, la parte que se usa cada día (instalar pide systemd y Tailscale de verdad): cómo elige el
// camino al servidor (por Tailscale, con «tailscale nc» por el socket de este PC y la llave que ya conoce; si no entra,
// por la VPN) y que la orden vaya una sola vez; cómo lanza la traída de copias, y qué mira cuando no hay camino; y que la
// contraseña del correo no pase nunca por una orden ni se vea al escribirla. Con un tailscale, un ssh y un
// traer-copias.sh fingidos.
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const SCRIPT = fileURLToPath(new URL('../desplegar/desde-tu-pc.sh', import.meta.url))
const carpetas: string[] = []
const servidores: Server[] = []
afterAll(() => {
  for (const s of servidores) s.close()
  for (const d of carpetas) rmSync(d, { recursive: true, force: true })
})

const IP_TS = '100.101.102.103'
const IP_VPN = '10.0.0.10'

interface Llamada { que: string; args: string[]; entrada: string }

/** Un PC de mentira: el Tailscale de este PC (un socket y un `tailscale` que contesta `ip -4 esme-faro` y apunta cada
 *  `nc`), servidor.conf, un ssh que apunta lo que recibe y lanza su ProxyCommand como el de verdad, y un
 *  traer-copias.sh fingido. `datos` es el nombre de la carpeta de datos (XDG_DATA_HOME), para probar rutas raras. */
async function pc(o: { conf?: string; enTailscale?: boolean; datos?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'faro-pc-'))
  carpetas.push(dir)
  const datos = join(dir, o.datos ?? 'datos')
  const base = join(datos, 'esme-faro'), pcDir = join(base, 'pc'), bin = join(dir, 'bin'), reg = join(dir, 'registro')
  for (const d of [join(base, 'tailscale'), join(pcDir, 'tailscale'), bin]) mkdirSync(d, { recursive: true })
  writeFileSync(reg, '')
  const llave = join(dir, 'llave del servidor')
  writeFileSync(llave, 'no es una llave')
  writeFileSync(join(pcDir, 'servidor.conf'), o.conf ?? [
    '# servidor.conf de prueba', 'USUARIO=ubuntu', 'NODO=esme-faro', `LLAVE=${llave}`, `POR_VPN=${IP_VPN}`, 'ALIAS=', '',
  ].join('\n'))
  const tsbin = join(base, 'tailscale', 'tailscale'), sock = join(pcDir, 'tailscale', 'tailscaled.sock')
  if (o.enTailscale !== false) {
    const s = createServer()
    servidores.push(s)
    await new Promise<void>((r) => s.listen(sock, r))
  }
  writeFileSync(tsbin, `#!/bin/bash
[[ "$1" == --socket=* ]] || exit 9
sock="\${1#--socket=}"
shift
if [ "$1" = nc ]; then { echo "== nc"; echo "--socket=$sock"; printf '%s\\n' "\${@:2}"; } >> "${reg}"; exit 0; fi
if [ "$1 $2 $3" = "ip -4 esme-faro" ] && [ -n "\${TS_IP:-}" ]; then echo "$TS_IP"; exit 0; fi
exit 1
`, { mode: 0o755 })
  // ssh: apunta sus argumentos (uno por línea) y lo que le llega por la entrada; con -n no la lee, como el de verdad.
  // Si lleva ProxyCommand lo lanza como ssh: cambia %h, %p y %% y se lo da a /bin/sh; un % que no conoce, o una orden
  // que falla, es no llegar (255). Sale con SSH_SONDA_TS_RC en la sonda, con SSH_TS_RC si la orden va por Tailscale y
  // con SSH_RC si va por la VPN. Con SSH_SONDA_ESPERA, la sonda deja esa marca y espera (para pulsar Ctrl+C en ella).
  writeFileSync(join(bin, 'ssh'), `#!/bin/bash
sonda=0 ts=0 proxy="" host=""
for a in "$@"; do
  [ "$a" = -n ] && sonda=1
  if [[ "$a" == ProxyCommand=* ]]; then ts=1; proxy="\${a#ProxyCommand=}"; fi
  if [ -z "$host" ] && [[ "$a" == *@* ]]; then host="\${a#*@}"; fi
done
{ echo "== ssh"; printf '%s\\n' "$@"; echo "-- entrada"; [ "$sonda" = 1 ] || cat; echo "-- fin"; } >> "${reg}"
if [ "$sonda" = 1 ] && [ -n "\${SSH_SONDA_ESPERA:-}" ]; then
  trap 'kill "$espera" 2>/dev/null; exit 255' INT
  sleep 30 & espera=$!
  : > "$SSH_SONDA_ESPERA"
  wait "$espera"
fi
if [ "$ts" = 1 ]; then
  orden=""
  while [ -n "$proxy" ]; do
    case "$proxy" in
      %%*) orden+=%; proxy="\${proxy:2}" ;;
      %h*) orden+="$host"; proxy="\${proxy:2}" ;;
      %p*) orden+=22; proxy="\${proxy:2}" ;;
      %*) echo "percent_expand: unknown key" >&2; exit 255 ;;
      *) orden+="\${proxy:0:1}"; proxy="\${proxy:1}" ;;
    esac
  done
  /bin/sh -c "$orden" </dev/null >/dev/null 2>&1 || exit 255
fi
if [ "$sonda" = 1 ] && [ -n "\${SSH_SONDA_ERR:-}" ]; then printf 'aviso de antes\\r\\n%s\\r\\n' "$SSH_SONDA_ERR" >&2; fi
if [ "$sonda" = 1 ]; then [ "$ts" = 1 ] && exit "\${SSH_SONDA_TS_RC:-0}"; exit "\${SSH_SONDA_VPN_RC:-0}"; fi
[ "$ts" = 1 ] && exit "\${SSH_TS_RC:-0}"
exit "\${SSH_RC:-0}"
`, { mode: 0o755 })
  copyFileSync(SCRIPT, join(pcDir, 'desde-tu-pc.sh')) // las órdenes llaman a la copia instalada
  // traer-copias.sh: apunta sus argumentos; sale con TRAER_MIRAR_RC si solo mira, con TRAER_TS_RC si va por Tailscale
  // (lleva --proxy-command) y con TRAER_VPN_RC si no.
  writeFileSync(join(pcDir, 'traer-copias.sh'), `#!/bin/bash
{ echo "== traer"; printf '%s\\n' "$@"; } >> "${reg}"
for a in "$@"; do [ "$a" = --solo-mirar ] && exit "\${TRAER_MIRAR_RC:-0}"; done
for a in "$@"; do [ "$a" = --proxy-command ] && exit "\${TRAER_TS_RC:-0}"; done
exit "\${TRAER_VPN_RC:-0}"
`, { mode: 0o755 })
  const env = (mas: Record<string, string> = {}) =>
    ({ PATH: `${bin}:/usr/bin:/bin`, HOME: dir, XDG_DATA_HOME: datos, TS_IP: IP_TS, ...mas })
  /** Las llamadas apuntadas: cada una con sus argumentos y, para ssh, lo que le llegó por la entrada. */
  const llamadas = (que?: string): Llamada[] =>
    readFileSync(reg, 'utf8').split(/^== /m).filter(Boolean).map((b) => {
      const [cabeza, ...resto] = b.split('\n')
      const corte = resto.indexOf('-- entrada')
      const args = corte >= 0 ? resto.slice(0, corte) : resto.filter((l) => l !== '')
      const entrada = corte >= 0 ? resto.slice(corte + 1, resto.indexOf('-- fin')).join('\n') : ''
      return { que: cabeza, args, entrada }
    }).filter((l) => que === undefined || l.que === que)
  return {
    dir, base, pcDir, llave, bin, tsbin, sock, env, llamadas,
    correr(args: string[], mas: Record<string, string> = {}, entrada = '') {
      const r = spawnSync('/bin/bash', [SCRIPT, ...args], { env: env(mas), cwd: dir, input: entrada, encoding: 'utf8', timeout: 30_000 })
      return { codigo: r.status, salida: `${r.stdout}${r.stderr}` }
    },
    /** Las sondas (ssh -n … true) y las órdenes de verdad, por separado. */
    sondas: () => llamadas('ssh').filter((l) => l.args.includes('-n')),
    ordenes: () => llamadas('ssh').filter((l) => !l.args.includes('-n')),
    /** Lo que se le dio a traer-copias.sh: el valor de una opción. */
    valor: (l: Llamada, opcion: string) => (l.args.includes(opcion) ? l.args[l.args.indexOf(opcion) + 1] : undefined),
  }
}

/** Si un `$(touch MAL)` se ha ejecutado en algún sitio: en la carpeta del PC de mentira (todo lo de dentro) o donde
 *  corren las pruebas. */
function seEjecutoMal(dir: string): boolean {
  if (existsSync(join(process.cwd(), 'MAL'))) return true
  return readdirSync(dir, { recursive: true, encoding: 'utf8' }).some((f) => basename(f) === 'MAL')
}

const opcion = (args: string[], o: string) => args[args.indexOf(o) + 1]

describe('llegar al servidor desde el PC', () => {
  it('elige el camino con una sonda corta por Tailscale, que no pregunta ni lee nada, y lanza la orden una vez por él', async () => {
    const p = await pc()
    const r = p.correr(['ssh', 'uptime'])
    expect(r.codigo).toBe(0)
    const [sonda, ...otras] = p.sondas()
    expect(otras).toEqual([])
    expect(sonda.args).toEqual(expect.arrayContaining(['-n', 'BatchMode=yes', 'ConnectTimeout=10', `HostKeyAlias=${IP_VPN}`]))
    // ssh se queda con el primer valor de cada opción: la sonda no puede llevar el tiempo de la orden.
    expect(sonda.args).not.toContain('ConnectTimeout=20')
    expect(sonda.args.slice(-2)).toEqual([`ubuntu@${IP_TS}`, 'true'])
    const [orden, ...mas] = p.ordenes()
    expect(mas).toEqual([])
    expect(orden.args).toContain(`HostKeyAlias=${IP_VPN}`)
    expect(orden.args).toContain('ConnectTimeout=20')
    expect(orden.args).not.toContain('ConnectTimeout=10')
    expect(opcion(orden.args, '-i')).toBe(p.llave)
    expect(orden.args).toContain('IdentitiesOnly=yes')
    expect(orden.args.slice(-2)).toEqual([`ubuntu@${IP_TS}`, 'uptime'])
    expect(orden.args).not.toContain('BatchMode=yes')
  })

  it('por Tailscale va con «tailscale nc» por el socket de este PC, sin ningún proxy SOCKS', async () => {
    const p = await pc()
    expect(p.correr(['ssh', 'uptime']).codigo).toBe(0)
    const [orden] = p.ordenes()
    const proxy = orden.args.find((a) => a.startsWith('ProxyCommand='))
    expect(proxy).toMatch(/ --socket=\S+ nc %h %p$/)
    expect(orden.args.join('\n')).not.toMatch(/nc -X|127\.0\.0\.1:/)
    // Lo que /bin/sh hizo con él: el tailscale de este PC, por su socket, hasta el servidor (una vez la sonda y otra la
    // orden).
    const nc = p.llamadas('nc')
    expect(nc).toHaveLength(2)
    for (const l of nc) expect(l.args).toEqual([`--socket=${p.sock}`, IP_TS, '22'])
  })

  it('con una ruta rara (espacios, $(…) y %), el ProxyCommand llega entero al shell y no ejecuta nada', async () => {
    const p = await pc({ datos: 'd $(touch MAL) 5%' })
    const r = p.correr(['ssh', 'uptime'])
    expect(r.salida).toBe('')
    expect(r.codigo).toBe(0)
    expect(p.llamadas('nc').map((l) => l.args[0])).toEqual([`--socket=${p.sock}`, `--socket=${p.sock}`])
    // Las órdenes del Faro que se escriben aquí llevan la ruta de este script: tampoco la ejecutan.
    expect(p.correr(['ordenes']).codigo).toBe(0)
    const e = spawnSync('/bin/bash', [join(p.base, 'bin', 'esme-faro'), 'estado'], { env: p.env(), cwd: p.dir, encoding: 'utf8' })
    expect(e.status).toBe(0)
    expect(p.ordenes().at(-1)?.args.at(-1)).toBe('~/.local/share/esme-faro/bin/esme-faro estado ')
    expect(seEjecutoMal(p.dir)).toBe(false)
  })

  it('ordenes lanzado desde el repo se instala antes: las órdenes nunca apuntan a un script que no existe', async () => {
    const p = await pc()
    rmSync(join(p.base, 'pc', 'desde-tu-pc.sh'))
    expect(p.correr(['ordenes']).codigo).toBe(0)
    for (const f of ['desde-tu-pc.sh', 'traer-copias.sh']) {
      expect(readFileSync(join(p.base, 'pc', f), 'utf8')).toBe(readFileSync(join(dirname(SCRIPT), f), 'utf8'))
    }
    const e = spawnSync('/bin/bash', [join(p.base, 'bin', 'esme-faro'), 'estado'], { env: p.env(), cwd: p.dir, encoding: 'utf8' })
    expect(e.status).toBe(0)
  })

  it('--sin-preguntar va antes del servidor (después sería parte de la orden)', async () => {
    const p = await pc()
    expect(p.correr(['ssh', '--sin-preguntar', 'true']).codigo).toBe(0)
    const [{ args }] = p.ordenes()
    expect(args.indexOf('BatchMode=yes')).toBeGreaterThan(-1)
    expect(args.indexOf('BatchMode=yes')).toBeLessThan(args.indexOf(`ubuntu@${IP_TS}`))
    expect(args.at(-1)).toBe('true')
  })

  it('lo que dice la orden se respeta, y un 255 después de elegir camino no repite la orden por la VPN', async () => {
    const p = await pc()
    expect(p.correr(['ssh', 'false'], { SSH_TS_RC: '3' }).codigo).toBe(3)
    expect(p.ordenes()).toHaveLength(1)

    // ssh sale con 255 si no llega, pero también al pulsar Ctrl+C: la orden (journalctl -f, una de esme-faro) no se lanza
    // otra vez por la VPN.
    const q = await pc()
    const r = q.correr(['ssh', 'journalctl -f'], { SSH_TS_RC: '255' })
    expect(r.codigo).toBe(255)
    expect(r.salida).not.toContain('VPN')
    expect(q.ordenes().map((l) => l.args.at(-2))).toEqual([`ubuntu@${IP_TS}`])
  })

  it('si la sonda no entra por Tailscale, la orden va por la VPN, con su llave y sin preguntar si se pidió', async () => {
    const p = await pc()
    const r = p.correr(['ssh', '--sin-preguntar', 'uptime'], { SSH_SONDA_TS_RC: '255' })
    expect(r.codigo).toBe(0)
    expect(r.salida).toContain('voy por la VPN')
    expect(p.sondas()).toHaveLength(1)
    const [vpn, ...mas] = p.ordenes()
    expect(mas).toEqual([])
    expect(vpn.args.slice(-2)).toEqual([`ubuntu@${IP_VPN}`, 'uptime'])
    expect(opcion(vpn.args, '-i')).toBe(p.llave)
    expect(vpn.args).toContain('IdentitiesOnly=yes')
    expect(vpn.args).toContain('BatchMode=yes')
    expect(vpn.args.some((a) => a.startsWith('ProxyCommand=') || a.startsWith('HostKeyAlias='))).toBe(false)
  })

  it('la sonda que llega hasta pedir la llave (frase sin agente) elige Tailscale; lo que dice ssh sale sin su \\r', async () => {
    const p = await pc()
    const r = p.correr(['ssh', 'uptime'], { SSH_SONDA_TS_RC: '255', SSH_SONDA_ERR: 'ubuntu@100.101.102.103: Permission denied (publickey).' })
    expect(r.codigo).toBe(0)
    expect(p.ordenes()).toHaveLength(1)
    expect(p.ordenes()[0].args.some((a) => a.startsWith('ProxyCommand='))).toBe(true)
    const q = await pc()
    const s = q.correr(['ssh', 'uptime'], { SSH_SONDA_TS_RC: '255', SSH_SONDA_ERR: 'Connection closed by UNKNOWN port 65535' })
    expect(s.salida).toContain('(«Connection closed by UNKNOWN port 65535»): voy por la VPN')
    expect(s.salida).not.toContain('\r')
    expect(q.ordenes()[0].args.at(-2)).toBe(`ubuntu@${IP_VPN}`)
  })

  it('una respuesta de «tailscale ip» que no es una dirección no se usa: va por la VPN', async () => {
    const p = await pc()
    const r = p.correr(['ssh', 'uptime'], { TS_IP: 'no conozco esme-faro' })
    expect(r.codigo).toBe(0)
    expect(p.llamadas('ssh').some((l) => l.args.some((a) => a.startsWith('ProxyCommand=')))).toBe(false)
    expect(p.ordenes()[0].args.at(-2)).toBe(`ubuntu@${IP_VPN}`)
  })

  it('una ruta con bytes no ASCII llega bien con /bin/sh y LC_ALL=C; una con comilla simple se rechaza con un motivo', async () => {
    const p = await pc({ datos: 'josé niño' })
    const r = p.correr(['ssh', 'uptime'], { LC_ALL: 'C', SHELL: '/bin/sh' })
    expect(r.codigo).toBe(0)
    expect(p.llamadas('nc').map((l) => l.args[0])).toEqual([`--socket=${p.sock}`, `--socket=${p.sock}`])
    const q = await pc({ datos: "d'ana" })
    const s = q.correr(['ssh', 'uptime'])
    expect(s.codigo).toBe(1)
    expect(s.salida).toContain('comilla simple')
    expect(q.ordenes()).toEqual([])
  })

  it('el instalador: el Tailscale de este PC no abre ningún proxy y la prueba de «entro por Tailscale» no usa la VPN', () => {
    const texto = readFileSync(SCRIPT, 'utf8')
    const unidad = texto.slice(texto.indexOf('esme-pc-tailscale.service" <<EOF'))
    expect(unidad.slice(0, unidad.indexOf('\nEOF'))).not.toMatch(/socks5|127\.0\.0\.1:/)
    expect(texto).toMatch(/desde-tu-pc\.sh" ssh --sin-preguntar --solo-tailscale true/)
  })

  it('Ctrl+C mientras elige camino: sale con 130 y no lanza la orden por ningún sitio', async () => {
    const p = await pc()
    const marca = join(p.dir, 'sondeando')
    // En su propio grupo de procesos, como una terminal: Ctrl+C llega a todos (al script y a la sonda).
    const h = spawn('/bin/bash', [SCRIPT, 'ssh', 'uptime'], { env: p.env({ SSH_SONDA_ESPERA: marca }), cwd: p.dir, detached: true, stdio: 'ignore' })
    const fin = new Promise<number | null>((r) => h.on('exit', (c) => r(c)))
    for (let i = 0; i < 120 && !existsSync(marca); i++) await new Promise((r) => setTimeout(r, 25))
    expect(existsSync(marca)).toBe(true)
    process.kill(-(h.pid as number), 'SIGINT')
    expect(await fin).toBe(130)
    expect(p.sondas()).toHaveLength(1)
    expect(p.ordenes()).toEqual([])
  }, 15_000)

  it('--solo-tailscale no usa nunca la VPN (ni sonda: es el único camino)', async () => {
    const p = await pc()
    const r = p.correr(['ssh', '--sin-preguntar', '--solo-tailscale', 'true'], { SSH_TS_RC: '255' })
    expect(r.codigo).toBe(255)
    expect(p.sondas()).toEqual([])
    const [ts, ...mas] = p.ordenes()
    expect(mas).toEqual([])
    expect(ts.args).toContain('BatchMode=yes')
    expect(ts.args.slice(-2)).toEqual([`ubuntu@${IP_TS}`, 'true'])

    const q = await pc()
    const s = q.correr(['ssh', '--solo-tailscale', '--sin-preguntar', 'true'], { TS_IP: '' })
    expect(s.codigo).toBe(255)
    expect(s.salida).toContain('No llego al servidor por Tailscale')
    expect(q.llamadas()).toEqual([])
  })

  it('sin VPN no hace falta sonda: va directo por Tailscale (y puede preguntar, como siempre)', async () => {
    const p = await pc()
    const conf = readFileSync(join(p.pcDir, 'servidor.conf'), 'utf8').replace(`POR_VPN=${IP_VPN}`, 'POR_VPN=')
    writeFileSync(join(p.pcDir, 'servidor.conf'), conf)
    expect(p.correr(['ssh', 'uptime']).codigo).toBe(0)
    expect(p.sondas()).toEqual([])
    const [ts, ...mas] = p.ordenes()
    expect(mas).toEqual([])
    expect(ts.args).not.toContain('BatchMode=yes')
    expect(ts.args.slice(-2)).toEqual([`ubuntu@${IP_TS}`, 'uptime'])
  })

  it('sin Tailscale va por la VPN, y sin ninguna de las dos lo dice', async () => {
    const p = await pc({ enTailscale: false })
    expect(p.correr(['ssh', 'uptime']).codigo).toBe(0)
    expect(p.sondas()).toEqual([])
    expect(p.ordenes().map((l) => l.args.at(-2))).toEqual([`ubuntu@${IP_VPN}`])

    const q = await pc()
    const conf = readFileSync(join(q.pcDir, 'servidor.conf'), 'utf8').replace(`POR_VPN=${IP_VPN}`, 'POR_VPN=')
    writeFileSync(join(q.pcDir, 'servidor.conf'), conf)
    const r = q.correr(['ssh', 'uptime'], { TS_IP: '' })
    expect(r.codigo).toBe(255)
    expect(r.salida).toContain('No llego al servidor')
    expect(q.llamadas()).toEqual([])
  })

  it('lo que entra por la entrada llega entero a la orden: la sonda no se lo come', async () => {
    const p = await pc()
    expect(p.correr(['ssh', 'cat > /dev/null'], {}, 'una clave de mentira\n').codigo).toBe(0)
    expect(p.sondas().map((l) => l.entrada)).toEqual([''])
    expect(p.ordenes().map((l) => l.entrada)).toEqual(['una clave de mentira'])
  })

  it('servidor.conf se lee sin ejecutarlo, y un valor raro no llega a ninguna orden', async () => {
    const p = await pc({ conf: 'USUARIO=$(touch MAL)\nNODO=esme-faro\n' })
    const r = p.correr(['ssh', 'uptime'])
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('el usuario del servidor no vale')
    expect(p.llamadas()).toEqual([])
    expect(seEjecutoMal(p.dir)).toBe(false)
  })

  it('servidor.conf: un $(…) en un valor que pasa la comprobación llega tal cual, sin ejecutarse', async () => {
    const llave = '/x$(touch MAL)'
    const p = await pc({ conf: `USUARIO=ubuntu\nNODO=esme-faro\nLLAVE=${llave}\nPOR_VPN=${IP_VPN}\n` })
    expect(p.correr(['ssh', 'uptime']).codigo).toBe(0)
    expect(opcion(p.ordenes()[0].args, '-i')).toBe(llave)
    expect(p.correr(['traer']).codigo).toBe(0)
    expect(p.valor(p.llamadas('traer')[0], '--llave')).toBe(llave)
    expect(seEjecutoMal(p.dir)).toBe(false)
  })

  it('un servidor.conf de antes, con su ALIAS y una línea SOCKS, va con ese alias y por tailscale nc', async () => {
    const p = await pc()
    const conf = readFileSync(join(p.pcDir, 'servidor.conf'), 'utf8').replace('ALIAS=', 'ALIAS=faro-viejo') + 'SOCKS=2080\n'
    writeFileSync(join(p.pcDir, 'servidor.conf'), conf)
    expect(p.correr(['ssh', 'uptime']).codigo).toBe(0)
    const [orden] = p.ordenes()
    expect(orden.args).toContain('HostKeyAlias=faro-viejo')
    expect(orden.args.join('\n')).not.toMatch(/nc -X|2080/)
    expect(p.correr(['traer']).codigo).toBe(0)
    const [traer] = p.llamadas('traer')
    expect(p.valor(traer, '--alias-llave')).toBe('faro-viejo')
    expect(traer.args.join('\n')).not.toMatch(/--socks|2080/)
  })
})

describe('la traída de copias desde el PC', () => {
  it('por Tailscale: con el mismo «tailscale nc» que ssh, el alias de la llave y a la carpeta de copias', async () => {
    const p = await pc()
    expect(p.correr(['traer']).codigo).toBe(0)
    const ll = p.llamadas('traer')
    expect(ll).toHaveLength(1)
    const [l] = ll
    expect(p.valor(l, '--desde')).toBe(`ubuntu@${IP_TS}`)
    expect(p.valor(l, '--alias-llave')).toBe(IP_VPN)
    expect(p.valor(l, '--llave')).toBe(p.llave)
    expect(p.valor(l, '--a')).toBe(join(p.base, 'copias-del-servidor'))
    expect(p.valor(l, '--quedan')).toBe('30')
    expect(l.args).not.toContain('--socks')
    // Lo mismo que lleva ssh por Tailscale.
    expect(p.correr(['ssh', 'uptime']).codigo).toBe(0)
    const proxy = p.ordenes()[0].args.find((a) => a.startsWith('ProxyCommand='))
    expect(`ProxyCommand=${p.valor(l, '--proxy-command')}`).toBe(proxy)
  })

  it('si por Tailscale no llega (75 o 76), prueba por la VPN; la salida es la del último intento', async () => {
    for (const [ts, vpn, sale] of [['75', '0', 0], ['76', '0', 0], ['76', '76', 76], ['75', '75', 75], ['76', '1', 1]] as const) {
      const p = await pc()
      const r = p.correr(['traer'], { TRAER_TS_RC: ts, TRAER_VPN_RC: vpn })
      expect(r.codigo, `${ts} y ${vpn}`).toBe(sale)
      const [primera, segunda, ...mas] = p.llamadas('traer')
      expect(mas).toEqual([])
      expect(p.valor(primera, '--desde')).toBe(`ubuntu@${IP_TS}`)
      expect(p.valor(segunda, '--desde')).toBe(`ubuntu@${IP_VPN}`)
      expect(p.valor(segunda, '--llave')).toBe(p.llave)
      expect(segunda.args).not.toContain('--proxy-command')
      expect(segunda.args).not.toContain('--alias-llave')
    }
  })

  it('si por Tailscale llegó y algo falló (1), no prueba la VPN: no lo arreglaría', async () => {
    const p = await pc()
    expect(p.correr(['traer'], { TRAER_TS_RC: '1' }).codigo).toBe(1)
    expect(p.llamadas('traer')).toHaveLength(1)
  })

  it('sin Tailscale va por la VPN', async () => {
    const p = await pc({ enTailscale: false })
    expect(p.correr(['traer'], { TRAER_VPN_RC: '75' }).codigo).toBe(75)
    const ll = p.llamadas('traer')
    expect(ll.map((l) => p.valor(l, '--desde'))).toEqual([`ubuntu@${IP_VPN}`])
  })

  it('sin Tailscale ni VPN mira igual lo de aquí (--solo-mirar) y sale con lo que diga: una copia vieja avisa', async () => {
    for (const rc of ['76', '75']) {
      const p = await pc({ enTailscale: false })
      const conf = readFileSync(join(p.pcDir, 'servidor.conf'), 'utf8').replace(`POR_VPN=${IP_VPN}`, 'POR_VPN=')
      writeFileSync(join(p.pcDir, 'servidor.conf'), conf)
      const r = p.correr(['traer'], { TRAER_MIRAR_RC: rc, ESME_PC_QUEDAN: '12' })
      expect(r.codigo).toBe(Number(rc))
      const [l, ...mas] = p.llamadas('traer')
      expect(mas).toEqual([])
      expect(l.args).toEqual(['--solo-mirar', '--a', join(p.base, 'copias-del-servidor'), '--quedan', '12'])
    }
  })
})

describe.skipIf(spawnSync('/bin/sh', ['-c', 'command -v script']).status !== 0)('las órdenes del Faro del servidor, desde el PC', () => {
  it('poner-correo: la contraseña se pide en la terminal, no se ve, y va entera solo por la entrada de ssh', async () => {
    const p = await pc()
    expect(p.correr(['ordenes']).codigo).toBe(0)
    const poner = join(p.base, 'bin', 'poner-correo')
    const clave = 'abcd efgh ijkl mnop'
    // Con una terminal de verdad (script), como cuando la lanza el creador; la contraseña se escribe cuando ya se pide,
    // como hace una persona: si se viera al escribirla, saldría en lo que enseña la terminal.
    const h = spawn('script', ['-qec', `/bin/bash ${poner} usuario@example.com --nombre Esme`, '/dev/null'], {
      env: { ...p.env(), TERM: 'dumb' }, cwd: p.dir,
    })
    let salida = '', escrita = false
    h.stdout.on('data', (b: Buffer) => {
      salida += b.toString()
      if (!escrita && salida.includes('Contraseña')) { escrita = true; h.stdin.write(`${clave}\n`) }
    })
    const reloj = setTimeout(() => h.kill(), 20_000)
    const codigo = await new Promise<number | null>((r) => h.on('close', (c) => r(c)))
    clearTimeout(reloj)
    expect(codigo).toBe(0)
    expect(salida).toContain('Contraseña de aplicación para usuario@example.com')
    expect(salida).not.toContain('abcd')
    // Por la orden, solo el usuario y las opciones; la contraseña, entera y solo por la entrada de la orden (la sonda
    // que elige el camino no se la come).
    const [l, ...mas] = p.ordenes()
    expect(mas).toEqual([])
    expect(l.args.at(-1)).toBe('bash ~/.local/share/esme-faro/app/desplegar/poner-correo.sh --usuario usuario@example.com --nombre Esme ')
    expect(l.entrada).toBe(clave)
    expect(p.sondas().map((s) => s.entrada)).toEqual([''])
    expect(p.llamadas().flatMap((x) => x.args).join('\n')).not.toContain('abcd')
  })

  it('poner-correo sin terminal no pide nada ni manda nada', async () => {
    const p = await pc()
    p.correr(['ordenes'])
    const r = spawnSync('/bin/bash', [join(p.base, 'bin', 'poner-correo'), 'usuario@example.com'], { input: 'clave\n', encoding: 'utf8', env: p.env(), cwd: p.dir })
    expect(r.status).toBe(2)
    expect(p.llamadas()).toEqual([])
  })

  it('esme-faro: cada argumento llega entero a la línea de órdenes del servidor', async () => {
    const p = await pc()
    p.correr(['ordenes'])
    const r = spawnSync('/bin/bash', [join(p.base, 'bin', 'esme-faro'), 'crear-creador', '--correo', 'a b@ejemplo.com'], {
      env: p.env(), cwd: p.dir, encoding: 'utf8',
    })
    expect(r.status).toBe(0)
    expect(p.ordenes()[0].args.at(-1)).toBe('~/.local/share/esme-faro/bin/esme-faro crear-creador --correo a\\ b@ejemplo.com ')
  })
})
