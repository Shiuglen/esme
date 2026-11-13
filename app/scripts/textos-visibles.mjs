// Los textos que ve una persona en la ventana, sacados del código con el AST de Babel (no con regex).
// Lo usa la prueba del glosario (src/renderer/lib/vocabulario.test.ts) y se puede correr a mano:
//   node scripts/textos-visibles.mjs            → las palabras viejas que quedan, con fichero y línea
//   node scripts/textos-visibles.mjs --todos    → todos los textos visibles (para revisar)
import { parse } from '@babel/parser'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Lo que una persona nunca debería leer: nombres de dentro o de antes. Cada uno dice qué se usa en su lugar. */
export const PALABRAS_VIEJAS = [
  { re: /\bmotor(es)?\b/iu, usa: 'IA (o el nombre del proveedor)' },
  { re: /\btaller\b/iu, usa: 'Tareas' },
  { re: /\breencarn\p{L}*/iu, usa: 'Reintentar con otra IA' },
  { re: /\brelevos?\b/iu, usa: 'Sigo con otra IA / por pasos' },
  { re: /\bparlamento\b|\bcomité\b/iu, usa: 'Por pasos' },
  { re: /\barenas?\b/iu, usa: 'Comparar' },
  { re: /\bconsejo\b/iu, usa: 'Pedir revisión / Comparar' },
  { re: /\bforja\b/iu, usa: 'Crear una herramienta' },
  { re: /\brecetas?\b/iu, usa: 'Atajos' },
  { re: /\btienda\b/iu, usa: 'Extensiones' },
  { re: /(?<!\p{L})mente(?!\p{L})/iu, usa: 'memoria' },
  { re: /\bcerebro\b/iu, usa: 'memoria' },
  { re: /\b[Pp]iel(es)?\b/u, usa: 'diseño' },   // en mayúsculas es el prefijo de los códigos viejos (ESME-PIEL-), que se siguen leyendo
  { re: /\basuntos?\b/iu, usa: 'tarea' },
  { re: /\bencargos?\b|\bencargar\b/iu, usa: 'tarea / Empezar' },
  { re: /\boficios?\b/iu, usa: 'espacio' },
  { re: /\bdesglose\b/iu, usa: 'Tiempo y coste' },
  { re: /\blienzos?\b/iu, usa: 'pizarra' },
  { re: /\brumbo\b/iu, usa: 'objetivos' },
  { re: /\babsorb\p{L}*/iu, usa: 'Añadir a la memoria' },
  { re: /\bespejo\b/iu, usa: 'Analizar un programa' },
  { re: /\bagenda\b/iu, usa: 'Programadas' },
  { re: /\ben tu equipo\b/iu, usa: 'en tu ordenador' },
  { re: /\btu equipo de agentes\b/iu, usa: 'tus agentes' },
  { re: /\bGemini CLI\b|\bQwen Code\b|\bOpenCode\b/u, usa: 'el proveedor (Gemini, Qwen, OpenRouter…), no el programa' },
]

/** Atributos de JSX que se leen en pantalla (o los lee un lector de pantalla). */
const ATRIBUTOS_VISIBLES = new Set(['title', 'aria-label', 'placeholder', 'label', 'alt', 'titulo', 'texto', 'nombre', 'descripcion',
  'subtitulo', 'pista', 'ayuda', 'vacio', 'mensaje', 'etiqueta', 'aviso', 'accion', 'contexto', 'aria-description', 'cuerpo', 'frase'])
/** Atributos, llamadas y claves que llevan clases o identificadores, nunca texto. */
const ATRIBUTOS_TECNICOS = new Set(['className', 'class', 'id', 'key', 'href', 'src', 'role', 'type', 'name', 'value', 'd', 'viewBox', 'fill', 'stroke',
  'style', 'htmlFor', 'aria-controls', 'aria-labelledby', 'aria-describedby', 'data-testid', 'target', 'rel', 'lang', 'autoComplete', 'inputMode', 'layoutId'])
const LLAMADAS_TECNICAS = new Set(['cn', 'clsx', 'cva', 'require', 'querySelector', 'querySelectorAll', 'getElementById', 'addEventListener',
  'removeEventListener', 'getItem', 'setItem', 'removeItem', 'leer', 'guardar', 'invoke', 'on', 'send', 'matchMedia', 'getPropertyValue', 'setProperty',
  'startsWith', 'endsWith', 'includes', 'split', 'replace', 'replaceAll', 'match', 'test', 'indexOf', 'join', 'RegExp', 'dispatchEvent', 'CustomEvent'])
const CLAVES_TECNICAS = /^(className|clase|clases|id|key|tipo|kind|estado|vista|filtro|canal|ruta|icono|forma|color|tono|evento|op|verb|engine|modelo|motor|proveedor)$/

/** Parece una lista de clases de Tailwind o un selector, no una frase. */
const pareceTecnico = (s) => {
  const fichas = s.trim().split(/\s+/)
  const tecnicas = fichas.filter((f) => /^[a-z0-9!@:_\-[\]/.%#()=,'">*&+]+$/.test(f) && /[-:[\]/.]/.test(f)).length
  return tecnicas / fichas.length >= 0.5
}
/** Una frase: tiene letras y un espacio, o empieza por mayúscula. */
const pareceFrase = (s) => /\p{L}{2,}/u.test(s) && !pareceTecnico(s) && (/\s/.test(s.trim()) || /^\p{Lu}/u.test(s.trim()))

const nombreDe = (callee) => callee?.type === 'Identifier' ? callee.name : callee?.type === 'MemberExpression' && !callee.computed ? callee.property.name : ''
const objetoDe = (callee) => callee?.type === 'MemberExpression' && callee.object.type === 'Identifier' ? callee.object.name : ''
const nombreAtributo = (a) => a.name.type === 'JSXNamespacedName' ? `${a.name.namespace.name}:${a.name.name.name}` : a.name.name

/** ¿Este literal está en un sitio técnico? `antes` son sus antepasados, del padre hacia arriba. */
function sitioTecnico(nodo, antes) {
  let hijo = nodo
  for (const p of antes) {
    switch (p.type) {
      case 'ImportDeclaration': case 'ExportNamedDeclaration': case 'ExportAllDeclaration': case 'ImportExpression': return true
      case 'JSXAttribute': return ATRIBUTOS_TECNICOS.has(nombreAtributo(p))
      case 'CallExpression': case 'NewExpression':
        if (LLAMADAS_TECNICAS.has(nombreDe(p.callee)) || objetoDe(p.callee) === 'console') return true
        break
      case 'ObjectProperty': if (p.key === hijo) return true; if (!p.computed && CLAVES_TECNICAS.test(p.key.name ?? p.key.value ?? '')) return true; break
      case 'MemberExpression': case 'OptionalMemberExpression': if (p.property === hijo) return true; break
      case 'BinaryExpression': if (/^(===|!==|==|!=|in)$/.test(p.operator)) return true; break
      case 'SwitchCase': if (p.test === hijo) return true; break
      case 'JSXExpressionContainer': case 'ReturnStatement': case 'VariableDeclarator': case 'BlockStatement': case 'Program': case 'ArrowFunctionExpression': return false
      default: if (p.type.startsWith('TS') && p.type !== 'TSAsExpression' && p.type !== 'TSSatisfiesExpression' && p.type !== 'TSNonNullExpression') return true
    }
    hijo = p
  }
  return false
}

const ficheros = (dir, fuera) => readdirSync(dir).flatMap((n) => {
  const r = join(dir, n)
  if (fuera.includes(n)) return []
  return statSync(r).isDirectory() ? ficheros(r, fuera) : /\.(tsx?|mts)$/.test(n) && !/\.(test|spec|d)\.tsx?$/.test(n) ? [r] : []
})

/** Recorre el árbol llamando a `f(nodo, antepasados)`; los antepasados van del padre hacia arriba. */
function recorre(nodo, f, antes = []) {
  if (!nodo || typeof nodo.type !== 'string') return
  f(nodo, antes)
  const sig = [nodo, ...antes]
  for (const k of Object.keys(nodo)) {
    if (k === 'loc' || k === 'start' || k === 'end' || k === 'extra' || k.endsWith('Comments')) continue
    const v = nodo[k]
    if (Array.isArray(v)) for (const h of v) recorre(h, f, sig)
    else if (v && typeof v.type === 'string') recorre(v, f, sig)
  }
}

/** Todos los textos visibles de los ficheros de `raiz` (por defecto, la ventana de la app sin laboratorio ni pruebas). */
export function textosVisibles(raiz = fileURLToPath(new URL('../src/renderer', import.meta.url)), fuera = ['laboratorio', 'node_modules']) {
  const out = []
  for (const f of ficheros(raiz, fuera)) {
    const ast = parse(readFileSync(f, 'utf8'), { sourceType: 'module', plugins: ['typescript', ...(f.endsWith('x') ? ['jsx'] : [])], errorRecovery: true })
    const fichero = relative(raiz, f).split(sep).join('/')
    const apunta = (n, texto, como) => { const t = texto.replace(/\s+/g, ' ').trim(); if (t) out.push({ fichero, linea: n.loc.start.line, texto: t, como }) }
    recorre(ast.program, (n, antes) => {
      const padre = antes[0]
      if (n.type === 'JSXText') { if (/\p{L}/u.test(n.value)) apunta(n, n.value, 'jsx') }
      else if (n.type === 'JSXAttribute' && n.value?.type === 'StringLiteral') {
        const a = nombreAtributo(n)
        if (ATRIBUTOS_VISIBLES.has(a) || (!ATRIBUTOS_TECNICOS.has(a) && pareceFrase(n.value.value))) apunta(n, n.value.value, `@${a}`)
      } else if (n.type === 'StringLiteral' && padre?.type !== 'JSXAttribute') {
        if (pareceFrase(n.value) && !sitioTecnico(n, antes)) apunta(n, n.value, 'texto')
      } else if (n.type === 'TemplateLiteral' && padre?.type !== 'TaggedTemplateExpression') {
        const t = n.quasis.map((q) => q.value.cooked ?? q.value.raw).join(' … ')
        if (pareceFrase(t) && !sitioTecnico(n, antes)) apunta(n, t, 'plantilla')
      }
    })
  }
  return out
}

/** Las palabras viejas que quedan en lo visible, menos las que la lista de excepciones deja con su motivo. */
export function palabrasViejas(textos = textosVisibles(), excepciones = []) {
  const hallazgos = []
  for (const t of textos) for (const p of PALABRAS_VIEJAS) {
    const m = t.texto.match(p.re)
    if (!m) continue
    if (excepciones.some((e) => e.fichero === t.fichero && e.palabra.toLowerCase() === m[0].toLowerCase())) continue
    hallazgos.push({ ...t, palabra: m[0], usa: p.usa })
  }
  return hallazgos
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const todos = process.argv.includes('--todos')
  const filas = todos ? textosVisibles() : palabrasViejas()
  for (const h of filas) console.log(`${h.fichero}:${h.linea}\t${todos ? h.como : h.palabra}\t${h.texto.slice(0, 140)}`)
  console.error(`${filas.length} ${todos ? 'textos visibles' : 'palabras viejas'}`)
}
