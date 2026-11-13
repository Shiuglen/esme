import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { adondeSeLleva, aplicarParche, cambiosCopia, commitCopia, crearCopia, diffCopia, dondeTrabaja, exportarCopia, gitReal, parcheCopia, puntosCopia, quitarCopia, raizRepo, volverAlPunto } from './copias'

let raiz = ''
let repo = ''
let dirCopias = ''
const g = (cwd: string, ...args: string[]) => gitReal(['-c', 'user.name=T', '-c', 'user.email=t@t', ...args], { cwd })

beforeEach(async () => {
  raiz = await mkdtemp(join(tmpdir(), 'esme-copias-'))
  repo = join(raiz, 'repo'); dirCopias = join(raiz, 'copias')
  await g(raiz, 'init', '-q', repo)
  await writeFile(join(repo, 'a.txt'), 'uno\ndos\ntres\n')
  await g(repo, 'add', '-A')
  await g(repo, 'commit', '-q', '-m', 'inicial')
})
afterEach(async () => { await rm(raiz, { recursive: true, force: true }) })

describe('copias', () => {
  it('deja un punto por turno y se puede volver al anterior (deshacer un turno, no la tarea)', async () => {
    // La práctica que tiene MonoCode (MIT) y que Esme no tenía: los puntos son los commits de
    // la rama de la tarea, así que no hay estado nuevo que guardar.
    const c = await crearCopia({ carpeta: repo, id: 'puntos1', dirCopias })
    await writeFile(join(c.ruta, 'a.txt'), 'turno uno\n')
    await commitCopia(c, 'Esme: turno 1')
    await writeFile(join(c.ruta, 'a.txt'), 'turno dos\n')
    await commitCopia(c, 'Esme: turno 2')
    const puntos = await puntosCopia(c)
    expect(puntos.map((p) => p.mensaje)).toEqual(['Esme: turno 1', 'Esme: turno 2'])
    expect(puntos.map((p) => p.turno)).toEqual([1, 2])
    await volverAlPunto(c, puntos[0].sha)
    expect(await readFile(join(c.ruta, 'a.txt'), 'utf8')).toBe('turno uno\n')
    // y la carpeta del usuario, intacta
    expect(await readFile(join(repo, 'a.txt'), 'utf8')).toBe('uno\ndos\ntres\n')
  })

  it('un commit que no es un punto de turno no cuenta como turno', async () => {
    const c = await crearCopia({ carpeta: repo, id: 'puntos2', dirCopias })
    await writeFile(join(c.ruta, 'a.txt'), 'turno uno\n')
    await commitCopia(c, 'Esme: turno 1')
    await writeFile(join(c.ruta, 'b.txt'), 'otra cosa\n')
    await commitCopia(c, 'Esme: guardado en la rama')
    const puntos = await puntosCopia(c)
    expect(puntos.map((p) => p.turno)).toEqual([1, null])
  })

  it('crea un worktree en una rama esme/<id> con tu carpeta tal como está, sin tocarla', async () => {
    await writeFile(join(repo, 'sucio.txt'), 'sin commitear')
    const antes = await g(repo, 'status', '--porcelain')
    const head = (await g(repo, 'rev-parse', 'HEAD')).trim()
    const c = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
    expect((await stat(join(dirCopias, 'abc123'))).isDirectory()).toBe(true)
    expect(c.rama).toBe('esme/abc123')
    expect((await g(repo, 'branch', '--list', 'esme/abc123')).trim()).not.toBe('')
    expect((await g(repo, 'rev-parse', `${c.base}^`)).trim()).toBe(head)   // la foto cuelga de tu HEAD
    expect((await g(repo, 'rev-parse', 'HEAD')).trim()).toBe(head)
    expect(await g(repo, 'status', '--porcelain')).toBe(antes)
    expect(await readFile(join(c.ruta, 'sucio.txt'), 'utf8')).toBe('sin commitear')
  })

  it('cuenta cambios sin commitear y ficheros nuevos sin tocar el índice de la copia', async () => {
    const c = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
    await writeFile(join(c.ruta, 'a.txt'), 'uno\nDOS\ntres\ncuatro\n')
    await writeFile(join(c.ruta, 'nuevo.txt'), 'x\ny\n')
    const r = await cambiosCopia(c)
    expect(r.ficheros).toBe(2)
    expect(r.mas).toBe(4)
    expect(r.menos).toBe(1)
    expect(r.lista).toContainEqual({ ruta: 'a.txt', mas: 2, menos: 1, binario: false })
    expect(r.lista).toContainEqual({ ruta: 'nuevo.txt', mas: 2, menos: 0, binario: false })
    expect(await g(c.ruta, 'status', '--porcelain')).toContain('?? nuevo.txt')
  })

  // 8-nov: los hooks del Claude Code de la persona (aquí, un hook externo) escriben su .hooks-local/ en cada carpeta donde trabaja el
  // agente; salía en la revisión como 6 ficheros más y aplicar los metía en su proyecto.
  it('los restos que dejan las herramientas del agente no cuentan ni viajan a tu carpeta', async () => {
    const c = await crearCopia({ carpeta: repo, id: 'restos1', dirCopias })
    await writeFile(join(c.ruta, 'a.txt'), 'uno\nDOS\ntres\n')
    await mkdir(join(c.ruta, '.hooks-local'), { recursive: true })
    await writeFile(join(c.ruta, '.hooks-local', 'facts.jsonl'), '{}\n')
    await writeFile(join(c.ruta, '.aider.chat.history.md'), '# chat\n')
    await commitCopia(c, 'Esme: turno 1')   // aunque el punto del turno se los llevara a la rama
    await writeFile(join(c.ruta, '.hooks-local', 'receipt.json'), '{}\n')
    const r = await cambiosCopia(c)
    expect(r.lista.map((f) => f.ruta)).toEqual(['a.txt'])
    const parche = await parcheCopia(c)
    expect(parche).toContain('a.txt')
    expect(parche).not.toContain('.hooks-local')
    expect(parche).not.toContain('.aider')
  })

  it('cuenta también lo que el motor haya commiteado dentro de la copia', async () => {
    const c = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
    await writeFile(join(c.ruta, 'b.txt'), 'hola\n')
    await g(c.ruta, 'add', '-A')
    await g(c.ruta, 'commit', '-q', '-m', 'del motor')
    const r = await cambiosCopia(c)
    expect(r).toMatchObject({ ficheros: 1, mas: 1, menos: 0 })
  })

  it('cuenta los binarios como fichero sin líneas', async () => {
    const c = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
    await writeFile(join(c.ruta, 'img.bin'), Buffer.from([0, 1, 2, 0, 255, 0]))
    const r = await cambiosCopia(c)
    expect(r.lista).toContainEqual({ ruta: 'img.bin', mas: 0, menos: 0, binario: true })
  })

  it('el diff incluye el contenido de los ficheros nuevos', async () => {
    const c = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
    await writeFile(join(c.ruta, 'nuevo.txt'), 'contenido-unico\n')
    const d = await diffCopia(c)
    expect(d.truncado).toBe(false)
    expect(d.texto).toContain('+contenido-unico')
  })

  it('el diff se trunca a 1.500.000 caracteres', async () => {
    const c = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
    await writeFile(join(c.ruta, 'enorme.txt'), 'x'.repeat(1_700_000) + '\n')
    const d = await diffCopia(c)
    expect(d.truncado).toBe(true)
    expect(d.texto.length).toBe(1_500_000)
  })

  it('sin carpeta crea un repo nuevo con commit de partida', async () => {
    const c = await crearCopia({ carpeta: null, id: 'nuevo1', dirCopias })
    expect(c.rama).toBeNull(); expect(c.repo).toBeNull()
    expect(c.base).toBe((await g(c.ruta, 'rev-parse', 'HEAD')).trim())
    expect((await g(c.ruta, 'log', '--format=%s')).trim()).toBe('Esme: punto de partida')
    expect((await cambiosCopia(c)).ficheros).toBe(0)
  })

  describe('cualquier carpeta, no solo un repositorio con commits', () => {
    const existe = (r: string) => stat(r).then(() => true, () => false)
    const plana = () => join(raiz, 'plana')
    const prepararPlana = async () => {
      const p = plana()
      await mkdir(join(p, 'sub'), { recursive: true }); await mkdir(join(p, 'node_modules', 'x'), { recursive: true })
      await writeFile(join(p, 'a.txt'), 'uno\ndos\ntres\n')
      await writeFile(join(p, 'sub', 'b.txt'), 'be\n')
      await writeFile(join(p, 'img.bin'), Buffer.from([0, 1, 2, 0, 255]))
      await writeFile(join(p, 'node_modules', 'x', 'index.js'), 'module.exports = 1\n')
      await writeFile(join(p, '.env'), 'CLAVE=secreta\n')
      await writeFile(join(p, '.env.example'), 'CLAVE=\n')
      return p
    }

    it('una carpeta sin git se copia sin dependencias ni .env, y tu carpeta no se toca', async () => {
      const p = await prepararPlana()
      expect(await raizRepo(p)).toBeNull()
      const c = await crearCopia({ carpeta: p, id: 'plana1', dirCopias })
      expect(c.repo).toBeNull(); expect(c.rama).toBeNull(); expect(c.destino).toBe(p)
      expect(adondeSeLleva(c)).toBe(p); expect(dondeTrabaja(c)).toBe(c.ruta)
      expect(await readFile(join(c.ruta, 'a.txt'), 'utf8')).toBe('uno\ndos\ntres\n')
      expect(await readFile(join(c.ruta, 'sub', 'b.txt'), 'utf8')).toBe('be\n')
      expect([...await readFile(join(c.ruta, 'img.bin'))]).toEqual([0, 1, 2, 0, 255])
      expect(await existe(join(c.ruta, '.env.example'))).toBe(true)
      expect(await existe(join(c.ruta, '.env'))).toBe(false)
      expect(await existe(join(c.ruta, 'node_modules'))).toBe(false)
      expect((await cambiosCopia(c)).ficheros).toBe(0)
      expect(await existe(join(p, '.git'))).toBe(false)   // nada de git en la carpeta de la persona
    })

    it('lo hecho en la copia de una carpeta sin git se lleva de vuelta a ella, y se deshace', async () => {
      const p = await prepararPlana()
      const c = await crearCopia({ carpeta: p, id: 'plana1', dirCopias })
      await writeFile(join(c.ruta, 'a.txt'), 'uno\nDOS\ntres\n')
      await writeFile(join(c.ruta, 'nuevo.txt'), 'hola\n')
      await writeFile(join(c.ruta, 'img.bin'), Buffer.from([9, 9, 0, 9]))
      await rm(join(c.ruta, 'sub', 'b.txt'))
      const parche = await parcheCopia(c)
      expect(await aplicarParche(adondeSeLleva(c)!, parche)).toEqual({ ok: true })
      expect(await readFile(join(p, 'a.txt'), 'utf8')).toBe('uno\nDOS\ntres\n')
      expect(await readFile(join(p, 'nuevo.txt'), 'utf8')).toBe('hola\n')
      expect([...await readFile(join(p, 'img.bin'))]).toEqual([9, 9, 0, 9])
      expect(await existe(join(p, 'sub', 'b.txt'))).toBe(false)
      expect(await readFile(join(p, '.env'), 'utf8')).toBe('CLAVE=secreta\n')   // lo que no viajó sigue igual
      expect(await existe(join(p, 'node_modules', 'x', 'index.js'))).toBe(true)
      expect(await aplicarParche(p, parche, { inverso: true })).toEqual({ ok: true })
      expect(await readFile(join(p, 'a.txt'), 'utf8')).toBe('uno\ndos\ntres\n')
      expect(await readFile(join(p, 'sub', 'b.txt'), 'utf8')).toBe('be\n')
      expect(await existe(join(p, 'nuevo.txt'))).toBe(false)
    })

    it('la copia de una carpeta sin git que ya existe se sigue: su trabajo no se pierde al reiniciar', async () => {
      const p = await prepararPlana()
      const c = await crearCopia({ carpeta: p, id: 'plana1', dirCopias })
      await writeFile(join(c.ruta, 'a.txt'), 'cambiado\n')
      const d = await crearCopia({ carpeta: p, id: 'plana1', dirCopias })
      expect(d.ruta).toBe(c.ruta); expect(d.base).toBe(c.base); expect(d.destino).toBe(p)
      expect((await cambiosCopia(d)).ficheros).toBe(1)
    })

    it('una carpeta demasiado grande para copiarla entera se rechaza diciendo cuánto pesa', async () => {
      const p = await prepararPlana()
      await expect(crearCopia({ carpeta: p, id: 'plana1', dirCopias, topes: { ficheros: 2, bytes: 1e9 } }))
        .rejects.toThrow(/tiene 4 ficheros .* demasiado para copiarla entera/)
      await expect(crearCopia({ carpeta: p, id: 'plana1', dirCopias, topes: { ficheros: 100, bytes: 10 } }))
        .rejects.toThrow(/demasiado para copiarla entera/)
    })

    it('una carpeta que no existe se dice con su nombre', async () => {
      const no = join(raiz, 'no-existe')
      await expect(crearCopia({ carpeta: no, id: 'x1', dirCopias })).rejects.toThrow(`No encuentro la carpeta «${no}».`)
    })

    it('un repo sin commits se copia igual y respeta su .gitignore', async () => {
      const vacio = join(raiz, 'vacio'); await g(raiz, 'init', '-q', vacio)
      await writeFile(join(vacio, '.gitignore'), 'secreto.txt\n')
      await writeFile(join(vacio, 'secreto.txt'), 'no viaja\n')
      await writeFile(join(vacio, 'main.py'), 'print(1)\n')
      const c = await crearCopia({ carpeta: vacio, id: 'vacio1', dirCopias })
      expect(c.repo).toBeNull(); expect(c.destino).toBe(vacio)
      expect(await readFile(join(c.ruta, 'main.py'), 'utf8')).toBe('print(1)\n')
      expect(await existe(join(c.ruta, 'secreto.txt'))).toBe(false)
      await writeFile(join(c.ruta, 'main.py'), 'print(2)\n')
      expect(await aplicarParche(adondeSeLleva(c)!, await parcheCopia(c))).toEqual({ ok: true })
      expect(await readFile(join(vacio, 'main.py'), 'utf8')).toBe('print(2)\n')
      expect((await g(vacio, 'status', '--porcelain')).includes('main.py')).toBe(true)   // su repo sigue sin commits, sin índice tocado
      await expect(g(vacio, 'rev-parse', 'HEAD')).rejects.toThrow()
    })
  })

  describe('lo que tenías sin commitear', () => {
    it('entra en la copia, no cuenta como trabajo de la tarea y aplicar no choca con ello', async () => {
      await writeFile(join(repo, 'a.txt'), 'uno\nDOS\ntres\n')          // a medias, sin commit
      await writeFile(join(repo, 'notas.txt'), 'mis notas\n')            // nuevo, sin seguir
      const headAntes = (await g(repo, 'rev-parse', 'HEAD')).trim()
      const c = await crearCopia({ carpeta: repo, id: 'medias1', dirCopias })
      expect(await readFile(join(c.ruta, 'a.txt'), 'utf8')).toBe('uno\nDOS\ntres\n')
      expect(await readFile(join(c.ruta, 'notas.txt'), 'utf8')).toBe('mis notas\n')
      expect((await cambiosCopia(c)).ficheros).toBe(0)
      await writeFile(join(c.ruta, 'a.txt'), 'uno\nDOS\nTRES\n')
      expect(await aplicarParche(repo, await parcheCopia(c))).toEqual({ ok: true })
      expect(await readFile(join(repo, 'a.txt'), 'utf8')).toBe('uno\nDOS\nTRES\n')
      expect(await readFile(join(repo, 'notas.txt'), 'utf8')).toBe('mis notas\n')
      expect((await g(repo, 'rev-parse', 'HEAD')).trim()).toBe(headAntes)            // tu rama no se movió
      expect((await g(repo, 'diff', '--cached', '--name-only')).trim()).toBe('')     // ni tu índice
    })

    it('sin nada a medias, la base es tu HEAD: no se crea ningún commit de más', async () => {
      const c = await crearCopia({ carpeta: repo, id: 'limpio1', dirCopias })
      expect(c.base).toBe((await g(repo, 'rev-parse', 'HEAD')).trim())
    })

    it('la base se recuerda: al reiniciar, tu trabajo a medias sigue sin contar como de la tarea', async () => {
      await writeFile(join(repo, 'a.txt'), 'uno\nDOS\ntres\n')
      const c = await crearCopia({ carpeta: repo, id: 'medias1', dirCopias })
      await writeFile(join(c.ruta, 'z.txt'), 'de la tarea\n')
      const d = await crearCopia({ carpeta: repo, id: 'medias1', dirCopias })
      expect(d.base).toBe(c.base)
      expect((await cambiosCopia(d)).lista.map((f) => f.ruta)).toEqual(['z.txt'])
    })

    it('las dependencias y los .env sin ignorar no se cuelan en la copia', async () => {
      await mkdir(join(repo, 'node_modules', 'x'), { recursive: true })
      await writeFile(join(repo, 'node_modules', 'x', 'i.js'), '1\n')
      await writeFile(join(repo, '.env'), 'CLAVE=secreta\n')
      const c = await crearCopia({ carpeta: repo, id: 'deps1', dirCopias })
      expect(await stat(join(c.ruta, 'node_modules')).then(() => true, () => false)).toBe(false)
      expect(await stat(join(c.ruta, '.env')).then(() => true, () => false)).toBe(false)
      expect(c.base).toBe((await g(repo, 'rev-parse', 'HEAD')).trim())
    })

    it('si lo nuevo sin seguir pesa demasiado, solo entran tus cambios en ficheros seguidos', async () => {
      await writeFile(join(repo, 'a.txt'), 'uno\nDOS\ntres\n')
      await writeFile(join(repo, 'enorme.dat'), 'x'.repeat(5000))
      const c = await crearCopia({ carpeta: repo, id: 'grande1', dirCopias, topes: { ficheros: 100, bytes: 1000 } })
      expect(await readFile(join(c.ruta, 'a.txt'), 'utf8')).toBe('uno\nDOS\ntres\n')
      expect(await stat(join(c.ruta, 'enorme.dat')).then(() => true, () => false)).toBe(false)
      expect(c.aviso).toMatch(/enorme|no entraron/)
    })

    it('quitar la copia borra también la marca de su base', async () => {
      await writeFile(join(repo, 'a.txt'), 'uno\nDOS\ntres\n')
      const c = await crearCopia({ carpeta: repo, id: 'medias1', dirCopias })
      expect((await g(repo, 'for-each-ref', 'refs/esme/')).trim()).not.toBe('')
      await quitarCopia(c, { dirCopias })
      expect((await g(repo, 'for-each-ref', 'refs/esme/')).trim()).toBe('')
    })
  })

  it('en una subcarpeta del repo, la copia es del repo entero pero se trabaja en la subcarpeta', async () => {
    await mkdir(join(repo, 'app', 'src'), { recursive: true })
    await writeFile(join(repo, 'app', 'src', 'x.ts'), 'export {}\n')
    await g(repo, 'add', '-A'); await g(repo, 'commit', '-q', '-m', 'app')
    const c = await crearCopia({ carpeta: join(repo, 'app'), id: 'sub1', dirCopias })
    expect(c.repo).toBe(await raizRepo(repo)); expect(c.sub).toBe('app')
    expect(dondeTrabaja(c)).toBe(join(c.ruta, 'app'))
    expect(await readFile(join(dondeTrabaja(c), 'src', 'x.ts'), 'utf8')).toBe('export {}\n')
    expect(adondeSeLleva(c)).toBe(c.repo)
  })

  it('dos copias del mismo repo usan ramas y carpetas distintas', async () => {
    const a = await crearCopia({ carpeta: repo, id: 'aaa111', dirCopias })
    const b = await crearCopia({ carpeta: repo, id: 'bbb222', dirCopias })
    expect(a.ruta).not.toBe(b.ruta); expect(a.rama).not.toBe(b.rama)
  })

  it('la copia que ya existe se adopte, no se rehace: su trabajo sigue ahí (la app se reinició)', async () => {
    const c = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
    await writeFile(join(c.ruta, 'a.txt'), 'ediciones del turno\n')
    await writeFile(join(c.ruta, 'lo que quedó.txt'), 'sin commitear, se queda\n')
    await commitCopia(c, 'Esme: turno 1')
    // El registro de la app pierde la copia (tareas.json sin ella): volver a pedirla con la misma id la encuentra.
    const d = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
    expect(d.ruta).toBe(c.ruta); expect(d.rama).toBe(c.rama)
    // el trabajo sigue: sus cambios frente a la base y sus puntos de turno
    expect((await cambiosCopia(d)).ficheros).toBe(2)
    expect((await puntosCopia(d)).map((p) => p.turno)).toEqual([1])
  })

  it('la rama huérfana (la copia se fue sin quitar la rama) se vuelve a criar, con su trabajo dentro', async () => {
    const c = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
    await writeFile(join(c.ruta, 'del turno.txt'), 'hecho\n')
    await commitCopia(c, 'Esme: turno 1')
    // el worktree desaparece a mano y la rama se queda abandona
    await rm(c.ruta, { recursive: true, force: true })
    const d = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
    expect(d.rama).toBe('esme/abc123')
    expect((await puntosCopia(d)).map((p) => p.turno)).toEqual([1])
    expect((await cambiosCopia(d)).ficheros).toBe(1)
  })

  it('un residuo sin git en el camino del Taller se limpia y la copia se crea en su sitio', async () => {
    const residuo = join(dirCopias, 'abc123')
    await mkdir(residuo, { recursive: true })
    await writeFile(join(residuo, 'cualquiera.txt'), 'basura\n')
    const c = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
    expect(c.rama).toBe('esme/abc123')
    expect(await readFile(join(c.ruta, 'a.txt'), 'utf8')).toBe('uno\ndos\ntres\n')
  })

  it('la carpeta nueva de Esme que ya existe se sigue, sin un commit de partida de más', async () => {
    const c = await crearCopia({ carpeta: null, id: 'nuevo1', dirCopias })
    await writeFile(join(c.ruta, 'x.txt'), 'algo\n')
    const d = await crearCopia({ carpeta: null, id: 'nuevo1', dirCopias })
    expect(d.ruta).toBe(c.ruta)
    expect((await g(d.ruta, 'log', '--format=%s')).trim()).toBe('Esme: punto de partida')
    expect((await cambiosCopia(d)).ficheros).toBe(1)
  })

  it('quitar borra el worktree y la rama, y se niega a borrar fuera del Taller', async () => {
    const c = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
    await quitarCopia(c, { dirCopias })
    await expect(stat(c.ruta)).rejects.toThrow()
    expect((await g(repo, 'branch', '--list', 'esme/abc123')).trim()).toBe('')
    expect((await g(repo, 'worktree', 'list')).trim().split('\n')).toHaveLength(1)

    const n = await crearCopia({ carpeta: null, id: 'nuevo1', dirCopias })
    await quitarCopia(n, { dirCopias })
    await expect(stat(n.ruta)).rejects.toThrow()

    await expect(quitarCopia({ id: 'x', ruta: repo, rama: null, base: 'x', repo: null }, { dirCopias })).rejects.toThrow('Ruta fuera de las copias de Esme: no se borra.')
    expect((await stat(repo)).isDirectory()).toBe(true)
  })

  it('quitar una copia guardada en su rama borra el worktree pero conserva la rama con lo guardado (B-16)', async () => {
    const c = await crearCopia({ carpeta: repo, id: 'guarda1', dirCopias })
    await writeFile(join(c.ruta, 'nuevo.txt'), 'guardado\n')
    const commit = await commitCopia(c, 'Esme: lo guardado')
    await quitarCopia(c, { dirCopias, conservarRama: true })
    await expect(stat(c.ruta)).rejects.toThrow()
    expect((await g(repo, 'rev-parse', 'esme/guarda1')).trim()).toBe(commit)
    expect(await g(repo, 'show', 'esme/guarda1:nuevo.txt')).toBe('guardado\n')
    expect((await g(repo, 'worktree', 'list')).trim().split('\n')).toHaveLength(1)
  })

  describe('llevar los cambios a casa', () => {
    const preparar = async () => {
      await writeFile(join(repo, 'borrar.txt'), 'adiós\n')
      await g(repo, 'add', '-A'); await g(repo, 'commit', '-q', '-m', 'más')
      const c = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
      await writeFile(join(c.ruta, 'a.txt'), 'uno\nDOS\ntres\n')
      await writeFile(join(c.ruta, 'nuevo.txt'), 'hola\n')
      await writeFile(join(c.ruta, 'img.bin'), Buffer.from([0, 1, 2, 0, 255, 0, 9]))
      await rm(join(c.ruta, 'borrar.txt'))
      return c
    }

    it('aplicarParche lleva cambios, ficheros nuevos, borrados y binarios al árbol de trabajo sin tocar el índice', async () => {
      const c = await preparar()
      const parche = await parcheCopia(c)
      const r = await aplicarParche(repo, parche)
      expect(r).toEqual({ ok: true })
      expect(await readFile(join(repo, 'a.txt'), 'utf8')).toBe('uno\nDOS\ntres\n')
      expect(await readFile(join(repo, 'nuevo.txt'), 'utf8')).toBe('hola\n')
      expect([...await readFile(join(repo, 'img.bin'))]).toEqual([0, 1, 2, 0, 255, 0, 9])
      await expect(stat(join(repo, 'borrar.txt'))).rejects.toThrow()
      expect((await g(repo, 'diff', '--cached', '--name-only')).trim()).toBe('')   // el índice sigue limpio
    })

    it('si tu carpeta cambió en esos ficheros, no toca nada y dice cuáles chocan', async () => {
      const c = await preparar()
      const parche = await parcheCopia(c)
      await writeFile(join(repo, 'a.txt'), 'uno\nOTRA COSA\ntres\n')
      const r = await aplicarParche(repo, parche)
      expect(r.ok).toBe(false)
      if (!r.ok) { expect(r.ficheros).toContain('a.txt'); expect(r.mensaje.length).toBeGreaterThan(0) }
      await expect(stat(join(repo, 'nuevo.txt'))).rejects.toThrow()
      expect(await readFile(join(repo, 'a.txt'), 'utf8')).toBe('uno\nOTRA COSA\ntres\n')
      await expect(stat(join(repo, 'borrar.txt'))).resolves.toBeTruthy()
    })

    it('el parche inverso deja la carpeta como estaba', async () => {
      const c = await preparar()
      const parche = await parcheCopia(c)
      const antes = await g(repo, 'status', '--porcelain')
      expect((await aplicarParche(repo, parche)).ok).toBe(true)
      expect(await aplicarParche(repo, parche, { inverso: true })).toEqual({ ok: true })
      expect(await g(repo, 'status', '--porcelain')).toBe(antes)
      expect(await readFile(join(repo, 'a.txt'), 'utf8')).toBe('uno\ndos\ntres\n')
    })

    it('commitCopia hace un commit y devuelve null si no hay nada', async () => {
      const c = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
      expect(await commitCopia(c, 'nada')).toBeNull()
      await writeFile(join(c.ruta, 'x.txt'), 'x\n')
      const sha = await commitCopia(c, 'Esme: prueba')
      expect(sha).toBe((await g(c.ruta, 'rev-parse', 'HEAD')).trim())
      expect((await g(c.ruta, 'log', '-1', '--format=%s')).trim()).toBe('Esme: prueba')
      expect(await commitCopia(c, 'otra')).toBeNull()
    })

    it('exportarCopia copia la carpeta con su historia y no pisa un destino existente', async () => {
      const c = await crearCopia({ carpeta: null, id: 'nuevo1', dirCopias })
      await writeFile(join(c.ruta, 'x.txt'), 'x\n')
      const destino = join(raiz, 'salida')
      await exportarCopia(c, destino)
      expect(await readFile(join(destino, 'x.txt'), 'utf8')).toBe('x\n')
      expect((await g(destino, 'log', '--format=%s')).trim()).toBe('Esme: punto de partida')
      await expect(exportarCopia(c, destino)).rejects.toThrow(`«${destino}» ya existe: elige otro nombre.`)
      const w = await crearCopia({ carpeta: repo, id: 'abc123', dirCopias })
      await expect(exportarCopia(w, join(raiz, 'otra'))).rejects.toThrow('Solo se exporta una tarea hecha en una carpeta nueva.')
    })
  })
})
