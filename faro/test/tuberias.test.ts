// Los scripts del despliegue van con `set -o pipefail`: una tubería falla si falla cualquiera de sus órdenes. Si la
// que lee acaba antes de leerlo todo (grep -q, grep -m, grep -l, head, un awk con exit), la que escribe puede recibir
// SIGPIPE: la tubería sale con 141 y la condición dice «no está» aunque esté. Pasa a veces, según quién llegue antes.
// En copia-noche.sh eso borraba copias buenas al azar (la comprobación de «se queda» decía que no). Aquí no se escribe
// así: se guarda la salida en una variable, o se usa un lector que lo lea todo (grep -c).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DESPLEGAR = fileURLToPath(new URL('../desplegar/', import.meta.url))

/** Una orden tras `|` que puede cerrar la tubería antes de leerlo todo. */
const LECTOR_QUE_CORTA = new RegExp([
  String.raw`\|\s*grep\b[^|;&]*?\s-[a-zA-Z]*[qmlL]`,                                 // grep -q, -m, -l, -L (también en grupo: -qxF)
  String.raw`\|\s*grep\b[^|;&]*?\s--(?:quiet|silent|max-count|files-with(?:out)?-match)`,
  String.raw`\|\s*head\b`,
  String.raw`\|\s*awk\b[^|]*\bexit\b`,
].join('|'))

/** Las líneas de un script (sin comentarios) que cortan una tubería con pipefail puesto. */
function tuberiasQueCortan(texto: string): string[] {
  if (!/\bpipefail\b/.test(texto)) return []
  return texto.split('\n')
    .map((linea, i) => ({ linea, n: i + 1 }))
    .filter(({ linea }) => !/^\s*#/.test(linea) && LECTOR_QUE_CORTA.test(linea))
    .map(({ linea, n }) => `${n}: ${linea.trim()}`)
}

describe('las tuberías de los scripts con pipefail', () => {
  it('el detector ve los lectores que cortan y deja pasar los que lo leen todo', () => {
    const con = (l: string) => tuberiasQueCortan(`set -euo pipefail\n${l}\n`)
    for (const malo of [
      `if ! printf '%s\\n' "\${quedan[@]}" | grep -qxF -- "$d"; then rm -rf x; fi`,
      'TS funnel status 2>/dev/null | grep -q "127.0.0.1:8787"',
      'ps aux | grep -m1 node',
      'ls | grep -l x',
      'cat f | grep --quiet x',
      'sort f | head -n1',
      `ip route | awk '{print $3; exit}'`,
    ]) expect(con(malo), malo).toHaveLength(1)
    for (const bueno of [
      'ip -br addr | grep -c \'^tun\' >/dev/null',
      `grep -E '^[A-Z]+=' f | sed -E 's/a/b/'`,
      'printf x | tail -n 3',
      'sort -u f | grep -x -- "$d"',
      '# un comentario con | grep -q no cuenta',
      'grep -q x f',
    ]) expect(con(bueno), bueno).toEqual([])
    expect(tuberiasQueCortan('ps | grep -q x\n'), 'sin pipefail no aplica').toEqual([])
  })

  it('ningún script del despliegue corta una tubería', () => {
    const scripts = readdirSync(DESPLEGAR).filter((f) => f.endsWith('.sh'))
    expect(scripts.length).toBeGreaterThan(2)
    const malas = scripts.flatMap((f) => tuberiasQueCortan(readFileSync(join(DESPLEGAR, f), 'utf8')).map((l) => `${f}:${l}`))
    expect(malas).toEqual([])
  })
})
