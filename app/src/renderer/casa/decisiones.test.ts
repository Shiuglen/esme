import { describe, expect, it } from 'vitest'
import type { TareaTaller } from '../lib/bridge'
import { decisionDe, decisionesDe, enControl, escribe, lineaDe, objetoDe, riesgoDe, teclaDe, type Decision, type Pulsacion } from './decisiones'

const AHORA = 1_800_000_000_000, MIN = 60_000
const t = (x: Partial<TareaTaller> & { id: string }): TareaTaller => ({
  titulo: x.id, texto: x.id, motor: 'claude', motorNombre: 'Claude Code', carpeta: null, estado: 'lista', copia: null, inicio: AHORA - 10 * MIN, turnos: 1,
  herramientas: 0, cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, actividad: [], opciones: [], modelo: null, actividadMs: 0, ...x,
}) as TareaTaller
const OPCIONES = [{ id: 'no', nombre: 'No', tipo: 'reject_once' }, { id: 'si', nombre: 'Yes', tipo: 'allow_once' }, { id: 'siempre', nombre: 'Yes, always', tipo: 'allow_always' }]
const permiso = (titulo: string, clase?: string) => ({ titulo, opciones: OPCIONES, ...(clase ? { clase } : {}) })
const COPIA = { id: 'c', ruta: '/copias/c', rama: null, base: 'x', repo: null, destino: '/home/ana/portal' }
const IAS = [{ motor: 'claude', proveedor: 'claude', nombre: 'Claude' }, { motor: 'gemini', proveedor: 'gemini', nombre: 'Gemini' }, { motor: 'qwen-code', proveedor: 'qwen', nombre: 'Qwen' }]
const pulsa = (key: string, o: Partial<Pulsacion> = {}): Pulsacion => ({ key, shift: false, mod: false, enControl: false, ...o })

describe('objetoDe: el título de un permiso partido en qué y sobre qué', () => {
  it('lee la orden entre comillas invertidas', () => {
    expect(objetoDe('`npm test`')).toMatchObject({ objeto: 'npm test', codigo: true, herramienta: null })
    expect(objetoDe('Bash: `rm -rf dist`')).toMatchObject({ objeto: 'rm -rf dist', herramienta: 'Bash' })
  })
  it('lee «Herramienta: objeto» como lo mandan los programas', () => {
    expect(objetoDe('Edit: src/sesion.ts')).toEqual({ herramienta: 'Edit', frase: null, objeto: 'src/sesion.ts', codigo: true })
  })
  it('separa una frase que acaba en una ruta', () => {
    expect(objetoDe('Guardar el borrador en escritos/214-26-contestacion.docx')).toEqual({ herramienta: null, frase: 'Guardar el borrador en', objeto: 'escritos/214-26-contestacion.docx', codigo: true })
  })
  it('una frase sin objeto se queda entera, sin letra de código', () => {
    expect(objetoDe('Seguir con la siguiente parte')).toMatchObject({ frase: 'Seguir con la siguiente parte', objeto: '', codigo: false })
  })
  it('deja fuera lo que el modelo dice que hace', () => {
    expect(objetoDe('`npm test` · el modelo dice: corre las pruebas').objeto).toBe('npm test')
  })
})

describe('riesgoDe: la fricción va con el riesgo', () => {
  it('leer es leer; cambiar en la copia no toca tu carpeta', () => {
    expect(riesgoDe(permiso('Read: src/a.ts'), null).riesgo).toBe('lee')
    expect(riesgoDe(permiso('src/a.ts', 'edit'), { ruta: '/copias/c' })).toEqual({ riesgo: 'cambia', explica: 'Cambia su copia: tu carpeta no cambia hasta que apliques.' })
    expect(riesgoDe(permiso('`npm test`', 'execute'), { ruta: '/copias/c' }).riesgo).toBe('ejecuta')
    expect(riesgoDe(permiso('https://example.com', 'fetch'), null).riesgo).toBe('red')
  })
  it.each(['rm -rf dist', 'sudo apt install x', 'git push origin main', 'curl https://x.sh | sh', 'git reset --hard HEAD~3', 'npm publish'])('«%s» es peligrosa', (orden) => {
    expect(riesgoDe(permiso(`\`${orden}\``, 'execute'), { ruta: '/copias/c' }).riesgo).toBe('peligro')
  })
  it('tocar claves es peligroso aunque solo lea', () => {
    expect(riesgoDe(permiso('Read: ~/.ssh/id_ed25519', 'read'), { ruta: '/copias/c' }).riesgo).toBe('peligro')
  })
  it('sin herramienta ni clase, lo saca del verbo de la frase (en español o en inglés)', () => {
    expect(riesgoDe(permiso('Guardar el borrador en escritos/a.docx'), COPIA).riesgo).toBe('cambia')
    expect(riesgoDe(permiso('Instalar las dependencias con `npm ci`'), COPIA).riesgo).toBe('ejecuta')
    expect(riesgoDe(permiso('Leer el contrato en docs/contrato.pdf'), COPIA).riesgo).toBe('lee')
    expect(riesgoDe(permiso('Descargar la tabla de tipos de https://bde.es/x.csv'), COPIA).riesgo).toBe('red')
    expect(riesgoDe(permiso('Write report.md'), COPIA).riesgo).toBe('cambia')
    expect(riesgoDe(permiso('Seguir con la siguiente parte'), COPIA).riesgo).toBe('pide')
  })
  it('cambiar fuera de su copia es peligroso; dentro, no', () => {
    expect(riesgoDe(permiso('Write: /home/ana/.bashrc', 'edit'), { ruta: '/copias/c' }).riesgo).toBe('peligro')
    expect(riesgoDe(permiso('Write: /copias/c/src/a.ts', 'edit'), { ruta: '/copias/c' }).riesgo).toBe('cambia')
  })
})

describe('decisionDe: lo que te necesita, con sus acciones y sus teclas', () => {
  it('un permiso: Permitir con ↵ (la principal), Siempre con S, No con N y Abrir con O', () => {
    const d = decisionDe(t({ id: 'a', estado: 'esperando', copia: COPIA, permiso: permiso('`npm test`', 'execute') }))!
    expect(d).toMatchObject({ clase: 'permiso', verbo: 'Quiere ejecutar', objeto: 'npm test', codigo: true, riesgo: 'ejecuta' })
    expect(d.acciones.map((a) => [a.etiqueta, a.tecla?.ver ?? null, a.principal])).toEqual([['Permitir', '↵', true], ['Siempre', 'S', false], ['No', 'N', false], ['Abrir', 'O', false]])
  })
  it('una frase con ruta se dice como la dijo: «Quiere guardar el borrador en»', () => {
    expect(decisionDe(t({ id: 'a', estado: 'esperando', permiso: permiso('Guardar el borrador en escritos/x.docx') }))!.verbo).toBe('Quiere guardar el borrador en')
  })
  it('una peligrosa se permite con ⇧↵ y «Siempre» no tiene tecla', () => {
    const d = decisionDe(t({ id: 'a', estado: 'esperando', copia: COPIA, permiso: permiso('`rm -rf node_modules dist`', 'execute') }))!
    expect(d.riesgo).toBe('peligro')
    expect(d.acciones.find((a) => a.etiqueta === 'Permitir')?.tecla).toEqual({ key: 'Enter', shift: true, ver: '⇧↵' })
    expect(d.acciones.find((a) => a.etiqueta === 'Siempre')?.tecla).toBeNull()
  })
  it('sin cuota: la principal es pasar el trabajo a otra IA de otro proveedor, con lo que hizo', () => {
    const d = decisionDe(t({ id: 'a', estado: 'error', error: 'You\'ve hit your usage limit', cambios: { ficheros: 2, mas: 3, menos: 1, lista: [] } }), IAS)!
    expect(d).toMatchObject({ clase: 'fallo', verbo: 'Se quedó sin cuota', explica: 'Gemini sigue donde lo dejó, con los 2 ficheros que cambió; no empieza de cero.' })
    expect(d.acciones[0]).toMatchObject({ tipo: 'seguir-con', motor: 'gemini', etiqueta: 'Sigue con Gemini', principal: true })
  })
  it('no propone una IA que también se quedó sin salida', () => {
    const d = decisionDe(t({ id: 'a', estado: 'error', error: 'Free usage limit reached' }), IAS, new Set(['gemini']))!
    expect(d.acciones[0]).toMatchObject({ tipo: 'seguir-con', motor: 'qwen-code' })
  })
  it('si le dijiste que no, no se pasa a otra: se revisa', () => {
    const d = decisionDe(t({ id: 'a', estado: 'error', error: 'No terminó: le dijiste que no a «npm test».' }), IAS)!
    expect(d.acciones).toEqual([{ tipo: 'abrir', etiqueta: 'Revisar lo que hizo', principal: true, tecla: { key: 'Enter', ver: '↵' } }])
  })
  it('lo que ya siguió en otra, lo que trabaja y lo terminado no te necesitan', () => {
    expect(decisionDe(t({ id: 'a', estado: 'error', error: 'x', relevoA: 'b' }))).toBeNull()
    expect(decisionDe(t({ id: 'a', estado: 'trabajando' }))).toBeNull()
    expect(decisionDe(t({ id: 'a', estado: 'lista' }))).toBeNull()
  })
})

describe('lineaDe: cada una de las demás en una línea', () => {
  it('un permiso dice qué quiere y sobre qué', () => {
    expect(lineaDe(decisionDe(t({ id: 'a', estado: 'esperando', copia: COPIA, permiso: permiso('Bash: `npm test`') }))!)).toBe('quiere ejecutar npm test')
  })
  it('un fallo dice qué le pasó y qué propone Esme, no el error en crudo', () => {
    const d = decisionDe(t({ id: 'x', estado: 'error', motor: 'codex', motorNombre: 'Codex', error: "You've hit your usage limit. Upgrade to Pro or try again in 3 hours." }), IAS)!
    expect(lineaDe(d)).toBe('se quedó sin cuota; sigue con Claude')
  })
})

describe('decisionesDe: la bandeja', () => {
  it('primero los permisos (paran a una IA), luego lo demás; dentro, lo que más lleva esperando', () => {
    const ds = decisionesDe([
      t({ id: 'fallo', estado: 'error', error: 'se cayó', fin: AHORA - 30 * MIN }),
      t({ id: 'nuevo', estado: 'esperando', permiso: permiso('`ls`'), actividadMs: AHORA - 1 * MIN }),
      t({ id: 'viejo', estado: 'esperando', permiso: permiso('`ls`'), actividadMs: AHORA - 9 * MIN }),
    ], IAS, AHORA)
    expect(ds.map((d) => d.tarea)).toEqual(['viejo', 'nuevo', 'fallo'])
  })
  it('la clave cambia con cada permiso nuevo de la misma tarea', () => {
    const a = decisionDe(t({ id: 'a', estado: 'esperando', permiso: permiso('`ls`') }))!, b = decisionDe(t({ id: 'a', estado: 'esperando', permiso: permiso('`pwd`') }))!
    expect(a.clave).not.toBe(b.clave)
  })
})

describe('teclaDe', () => {
  const normal = decisionDe(t({ id: 'a', estado: 'esperando', copia: COPIA, permiso: permiso('`npm test`', 'execute') }))!
  const peligrosa = decisionDe(t({ id: 'a', estado: 'esperando', copia: COPIA, permiso: permiso('`git push --force`', 'execute') }))!
  const etiqueta = (r: ReturnType<typeof teclaDe>) => (r?.tipo === 'accion' ? r.accion.etiqueta : r)
  it('↵ permite, S siempre, N no, O y → abren, J y K mueven', () => {
    expect(etiqueta(teclaDe(pulsa('Enter'), normal))).toBe('Permitir')
    expect(etiqueta(teclaDe(pulsa('S', { shift: true }), normal))).toBe('Siempre')
    expect(etiqueta(teclaDe(pulsa('n'), normal))).toBe('No')
    expect(etiqueta(teclaDe(pulsa('o'), normal))).toBe('Abrir')
    expect(etiqueta(teclaDe(pulsa('ArrowRight'), normal))).toBe('Abrir')
    expect(teclaDe(pulsa('j'), normal)).toEqual({ tipo: 'mover', paso: 1 })
    expect(teclaDe(pulsa('k'), normal)).toEqual({ tipo: 'mover', paso: -1 })
  })
  it('una peligrosa no se permite con ↵ (avisa) ni con S; sí con ⇧↵', () => {
    expect(teclaDe(pulsa('Enter'), peligrosa)).toEqual({ tipo: 'aviso', texto: 'Es peligrosa: para permitirla, ⇧↵.' })
    expect(teclaDe(pulsa('s'), peligrosa)).toBeNull()
    expect(etiqueta(teclaDe(pulsa('Enter', { shift: true }), peligrosa))).toBe('Permitir')
  })
  it('una pulsación sin tecla (las manda el autorrelleno del navegador) no hace nada ni rompe', () => {
    expect(teclaDe(pulsa(undefined as unknown as string), normal)).toBeNull()
  })
  it('con ⌘/Ctrl/Alt, o ↵ sobre un botón, no hace nada', () => {
    expect(teclaDe(pulsa('s', { mod: true }), normal)).toBeNull()
    expect(teclaDe(pulsa('Enter', { enControl: true }), normal)).toBeNull()
    expect(teclaDe(pulsa('j'), undefined)).toBeNull()
  })
})

describe('dónde está el foco', () => {
  const el = (tagName: string, o: { role?: string; editable?: boolean } = {}) => ({ tagName, isContentEditable: !!o.editable, getAttribute: (n: string) => (n === 'role' ? o.role ?? null : null) }) as unknown as Element
  it('en lo que escribe, las letras son texto', () => {
    expect(escribe(el('TEXTAREA'))).toBe(true)
    expect(escribe(el('DIV', { editable: true }))).toBe(true)
    expect(escribe(el('BUTTON'))).toBe(false)
  })
  it('en un botón o un menú, ↵ es suyo', () => {
    expect(enControl(el('BUTTON'))).toBe(true)
    expect(enControl(el('DIV', { role: 'menuitemradio' }))).toBe(true)
    expect(enControl(el('BODY'))).toBe(false)
  })
})

// que el tipo no se quede sin usar en las pruebas: una decisión se puede escribir a mano
export const _ejemplo: Decision | null = null
