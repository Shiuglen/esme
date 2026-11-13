// Las rutas con una expresión propia (`:p{…}`). En la app entera Hono acaba usando su TrieRouter, que mete la
// expresión tal cual dentro de una mayor: con `:p{google|github}`, el `|` la parte en dos y la ruta casa también con
// `googlex`, con `xgithub` o con `google/otra`. Así entró el fallo del 1-nov (la vuelta de Google caía en la ruta que
// empieza la entrada), y por eso el código escribe `{(?:google|apple|github)}`. Las pruebas de /entrar están en
// google.test.ts; aquí, las demás rutas con expresión, con sesión y en modo seguro, para que un 404 diga «no casa» y
// no «no tienes permiso». Y una guarda que recorre todas las rutas de la app.
import { describe, expect, it } from 'vitest'
import { crearCreador, porCorreo } from '../../src/cuentas/usuarios.ts'
import { ejecutar, uno } from '../../src/db/base.ts'
import { montar, type Faro } from '../ayuda.ts'

const CON_PROVEEDORES = { FARO_GOOGLE_ID: 'go-id', FARO_GOOGLE_SECRETO: 'go-secreto', FARO_GITHUB_ID: 'gh-id', FARO_GITHUB_SECRETO: 'gh-secreto' }

const cuantas = (f: Faro, sql: string, ...p: string[]) => Number(uno<{ n: number }>(f.ctx.db, sql, ...p)!.n)

describe('enlazar y quitar una cuenta: solo google, apple y github', () => {
  it('lo que se parece a un proveedor no llega a enlazar', async () => {
    const f = montar({ env: CON_PROVEEDORES })
    const ana = f.navegador()
    await ana.entrarConCodigo(f, 'ana@ejemplo.com') // recién entrada: está en modo seguro
    // La ruta de verdad llega y manda a Google: el 404 de abajo es que la ruta no casa.
    const bien = await ana.formulario('/cuenta/enlazar/google', {})
    expect(bien.status).toBe(303)
    expect(new URL(bien.headers.get('location')!).hostname).toBe('accounts.google.com')
    for (const ruta of ['/cuenta/enlazar/googlex', '/cuenta/enlazar/google/x', '/cuenta/enlazar/xgithub']) {
      expect((await ana.formulario(ruta, {})).status, ruta).toBe(404)
    }
    // Ninguna empezó otro enlace: solo queda la ceremonia de la de verdad.
    expect(cuantas(f, "select count(*) n from ceremonias where tipo like 'oauth-%'")).toBe(1)
  })

  it('lo que se parece a un proveedor no llega a quitar una cuenta enlazada', async () => {
    const f = montar({ env: CON_PROVEEDORES })
    const ana = f.navegador()
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const id = porCorreo(f.ctx, 'ana@ejemplo.com')!.id
    for (const [p, s] of [['github', 'gh-1'], ['google', 'g-1']]) {
      ejecutar(f.ctx.db, 'insert into identidades (proveedor, sujeto, usuario_id, correo, creada_en) values (?, ?, ?, null, ?)', p, s, id, f.ahora)
    }
    for (const ruta of ['/cuenta/enlazadas/gitlab/apple/quitar', '/cuenta/enlazadas/googlex/g-1/quitar', '/cuenta/enlazadas/xgithub/gh-1/quitar', '/cuenta/enlazadas/google/g-1/quitar/x']) {
      expect((await ana.formulario(ruta, {})).status, ruta).toBe(404)
    }
    expect(cuantas(f, 'select count(*) n from identidades where usuario_id = ?', id)).toBe(2)
    // La de verdad, con la misma sesión, sí quita.
    expect((await ana.formulario('/cuenta/enlazadas/github/gh-1/quitar', {})).headers.get('location')).toBe('/cuenta?aviso=enlace-quitado#entrar')
    expect(cuantas(f, 'select count(*) n from identidades where usuario_id = ?', id)).toBe(1)
  })
})

describe('las acciones sobre una versión en el panel: solo salida, detener y retirar', () => {
  it('una ruta que se le parece no llega a la acción: la versión sigue como estaba', async () => {
    const f = montar()
    crearCreador(f.ctx, 'usuario@ejemplo.com', 'Operador')
    const operador = f.navegador()
    await operador.entrarConCodigo(f, 'usuario@ejemplo.com') // el creador, en modo seguro
    ejecutar(f.ctx.db, `insert into versiones (id, producto, canal, version, serie, manifiesto, firma, estado, porcentaje, autor, creada_en)
      values ('v_prueba', 'esme', 'estable', '0.2.0', 1, '{}', 'x', 'completa', 100, 'llave:a_x', ?)`, f.ahora)
    const estado = () => uno<{ estado: string }>(f.ctx.db, "select estado from versiones where id = 'v_prueba'")!.estado
    for (const ruta of ['salidax', 'salida/x', 'detenerx', 'xretirar'].map((a) => `/panel/versiones/v_prueba/${a}`)) {
      expect((await operador.formulario(ruta, { porcentaje: '50' })).status, ruta).toBe(404)
    }
    expect(estado()).toBe('completa')
    // La de verdad, con la misma sesión, sí llega.
    expect((await operador.formulario('/panel/versiones/v_prueba/detener', {})).headers.get('location')).toBe('/panel/versiones?aviso=cambiado')
    expect(estado()).toBe('detenida')
  })
})

// ——— La guarda ———

/** Lo que va entre llaves en cada parámetro con expresión (`:p{…}`), con las llaves de dentro (`\d{6}`) incluidas. */
function expresiones(ruta: string): string[] {
  const out: string[] = []
  for (let i = ruta.indexOf('{'); i !== -1; i = ruta.indexOf('{', i + 1)) {
    let prof = 0, j = i
    for (; j < ruta.length; j++) {
      if (ruta[j] === '\\') { j++; continue }
      if (ruta[j] === '{') prof++
      else if (ruta[j] === '}' && --prof === 0) break
    }
    out.push(ruta.slice(i + 1, j))
    i = j
  }
  return out
}

/** ¿Hay un `|` cuyo grupo más cercano no es `(?:…)`? Uno suelto parte la ruta en dos; la regla de la casa es `(?:…)`
 *  (un grupo que captura no cuenta). Dentro de una clase (`[a|b]`), `|` es un carácter más. */
function alternanciaSuelta(expr: string): boolean {
  const grupos: boolean[] = [] // por cada grupo abierto: ¿es (?:…)?
  let enClase = false
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i]
    if (ch === '\\') { i++; continue }
    if (enClase) { if (ch === ']') enClase = false; continue }
    if (ch === '[') enClase = true
    else if (ch === '(') grupos.push(expr.startsWith('(?:', i))
    else if (ch === ')') grupos.pop()
    else if (ch === '|' && !grupos.at(-1)) return true
  }
  return false
}

describe('ninguna ruta de la app tiene una alternancia sin agrupar', () => {
  it('la guarda distingue lo agrupado de lo suelto', () => {
    expect(alternanciaSuelta('google|github')).toBe(true)
    expect(alternanciaSuelta('(?:google|github)')).toBe(false)
    expect(alternanciaSuelta('(google|github)')).toBe(true)
    expect(alternanciaSuelta('(?:a)|b')).toBe(true)
    expect(alternanciaSuelta('(?:x(?:a|b))')).toBe(false)
    expect(alternanciaSuelta('latest(?:-linux|-linux-arm64|-mac)?\\.yml')).toBe(false)
    expect(alternanciaSuelta('[a|b]+')).toBe(false)
    expect(alternanciaSuelta('a\\|b')).toBe(false)
    expect(expresiones('/x/:p{(?:a|b)}/:q{\\d{6}}/y')).toEqual(['(?:a|b)', '\\d{6}'])
    expect(expresiones('/x/:p/y')).toEqual([])
  })

  it('todas las rutas con expresión de la app entera agrupan su alternancia', () => {
    const f = montar({ env: CON_PROVEEDORES })
    const rutas = [...new Set(f.app.routes.map((r) => r.path))].filter((r) => expresiones(r).length)
    // Que la guarda mira de verdad: las rutas que se sabe que llevan expresión están en la lista.
    for (const inicio of ['/entrar/:p{', '/cuenta/enlazar/:p{', '/cuenta/enlazadas/:p{', '/panel/versiones/:id/:accion{', '/v1/versiones/:id/:accion{']) {
      expect(rutas.some((r) => r.startsWith(inicio)), inicio).toBe(true)
    }
    expect(rutas.filter((r) => expresiones(r).some(alternanciaSuelta))).toEqual([])
  })
})
