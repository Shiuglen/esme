// La foto de la página: lo que la IA ve, en pocas fichas. Puro: entra el árbol que leyó el guion (guiones.ts) y sale
// un texto compacto con una referencia por cada cosa que se puede tocar (`e1`, `e2`…), su rol, su nombre, su valor y
// sus estados, más el texto que está a la vista.
//
// Las referencias son ESTABLES entre fotos: el mismo elemento vivo conserva la suya (por el número que le dio la
// página), y si la página lo rehízo (React y compañía tiran el botón y ponen otro igual) la recupera por su firma
// (rol, nombre, clave y orden entre los iguales). Una referencia nueva nunca reutiliza el número de otra.
import { esCampoPago, esContrasena, formulariosDe } from './permisos'
import type { CrudoPagina, ElementoFoto, Foto, NodoPagina } from './tipos'

export type MemoriaRefs = { siguiente: number; doc: string; porPid: Map<number, string>; porFirma: Map<string, string> }
export const memoriaRefs = (): MemoriaRefs => ({ siguiente: 1, doc: '', porPid: new Map(), porFirma: new Map() })
const MAX_FIRMAS = 3000

export const INTERACTIVOS = new Set(['link', 'button', 'textbox', 'searchbox', 'checkbox', 'radio', 'combobox', 'listbox', 'option',
  'slider', 'spinbutton', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'treeitem'])
const ROL: Record<string, string> = {
  link: 'enlace', button: 'botón', textbox: 'campo', searchbox: 'buscador', checkbox: 'casilla', radio: 'opción',
  combobox: 'lista', listbox: 'lista', option: 'opción', slider: 'deslizador', spinbutton: 'número', switch: 'interruptor',
  tab: 'solapa', menuitem: 'menú', menuitemcheckbox: 'menú', menuitemradio: 'menú', treeitem: 'rama',
}
const GRUPO: Record<string, string> = {
  form: 'formulario', dialog: 'diálogo', alertdialog: 'diálogo', navigation: 'navegación', table: 'tabla', menu: 'menú',
  tablist: 'solapas', search: 'búsqueda', alert: 'aviso', banner: 'cabecera', contentinfo: 'pie', iframe: 'marco',
}
export const rolEnEspanol = (rol: string) => ROL[rol] ?? rol

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()

/** Los nodos que se pueden tocar, en el orden del documento. */
export function interactivosDe(arbol: NodoPagina | null): NodoPagina[] {
  const out: NodoPagina[] = []
  const ver = (n: NodoPagina) => {
    if (INTERACTIVOS.has(n.rol) && typeof n.pid === 'number') { out.push(n); return }
    for (const h of n.hijos ?? []) ver(h)
  }
  if (arbol) ver(arbol)
  return out
}

/** Asigna las referencias: primero el mismo nodo vivo, luego la misma firma, y si no, una nueva. */
export function asignarRefs(mem: MemoriaRefs, doc: string, nodos: readonly NodoPagina[]): Map<number, string> {
  if (mem.doc !== doc) { mem.porPid = new Map(); mem.doc = doc }   // los números de otro documento no valen
  const usados = new Set<string>()
  const salida = new Map<number, string>()
  const firmas = new Map<number, string>()
  const cuenta = new Map<string, number>()
  for (const n of nodos) {
    const base = `${n.rol}|${norm(n.nombre ?? '')}|${n.clave ?? ''}`
    const k = cuenta.get(base) ?? 0
    cuenta.set(base, k + 1)
    firmas.set(n.pid!, `${base}#${k}`)
  }
  for (const n of nodos) {
    const r = mem.porPid.get(n.pid!)
    if (r && !usados.has(r)) { salida.set(n.pid!, r); usados.add(r) }
  }
  for (const n of nodos) {
    if (salida.has(n.pid!)) continue
    const r = mem.porFirma.get(firmas.get(n.pid!)!)
    if (r && !usados.has(r)) { salida.set(n.pid!, r); usados.add(r) }
  }
  for (const n of nodos) if (!salida.has(n.pid!)) { const r = `e${mem.siguiente++}`; salida.set(n.pid!, r); usados.add(r) }
  mem.porPid = new Map(nodos.map((n) => [n.pid!, salida.get(n.pid!)!]))
  for (const n of nodos) { mem.porFirma.delete(firmas.get(n.pid!)!); mem.porFirma.set(firmas.get(n.pid!)!, salida.get(n.pid!)!) }
  while (mem.porFirma.size > MAX_FIRMAS) mem.porFirma.delete(mem.porFirma.keys().next().value!)
  return salida
}

export type OpcionesFoto = { todo?: boolean; maxElementos?: number; maxTexto?: number }
const MAX_ELEMENTOS = 150
const MAX_TEXTO = 6000
const recorta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** Una línea por elemento: «e3 campo «Correo» = "ana@…" (email, obligatorio)». */
export function lineaDeElemento(e: ElementoFoto): string {
  const extra: string[] = []
  if (e.tipo && !['text', 'submit', 'button', 'select', 'textarea', 'checkbox', 'radio', 'search'].includes(e.tipo)) extra.push(e.tipo === 'password' ? 'contraseña' : e.tipo)
  if ((e.rol === 'textbox' || e.rol === 'spinbutton') && esCampoPago(e)) extra.push('pago')
  if (e.rol === 'button' && (e.tipo === 'submit' || (e.tipo === undefined && e.form !== undefined))) extra.push('envía el formulario')
  extra.push(...e.estados)
  if (e.opciones?.length) extra.push(e.opciones.slice(0, 8).join(' / ') + (e.opciones.length > 8 ? ' / …' : ''))
  const nombre = e.nombre ? `«${recorta(e.nombre, 80)}»` : e.clave ? `[${e.clave}]` : e.url ? recorta(e.url, 80) : '(sin nombre)'
  // el valor de una contraseña no viaja nunca, aunque la página lo diera
  const valor = e.valor ? ` = "${esContrasena(e) ? '••••' : recorta(e.valor, 60)}"` : ''
  return `${e.ref} ${rolEnEspanol(e.rol)} ${nombre}${valor}${extra.length ? ` (${extra.join(', ')})` : ''}`
}

/** La foto: los elementos con su referencia, los formularios y el texto compacto que viaja a la IA. */
export function hacerFoto(crudo: CrudoPagina, mem: MemoriaRefs, o: OpcionesFoto = {}): Foto {
  const nodos = interactivosDe(crudo.arbol)
  const refs = asignarRefs(mem, crudo.doc, nodos)
  const elementos: ElementoFoto[] = nodos.map((n) => ({
    ref: refs.get(n.pid!)!, pid: n.pid!, rol: n.rol, nombre: n.nombre ?? '', estados: n.estados ?? [],
    ...(n.valor !== undefined ? { valor: n.valor } : {}), ...(n.tipo ? { tipo: n.tipo } : {}), ...(n.auto ? { auto: n.auto } : {}),
    ...(n.clave ? { clave: n.clave } : {}), ...(n.form !== undefined ? { form: n.form } : {}), ...(n.url ? { url: n.url } : {}),
    ...(n.opciones?.length ? { opciones: n.opciones } : {}),
  }))
  const porPid = new Map(elementos.map((e) => [e.pid, e]))
  // Si hay demasiados, se quedan los que están a la vista y los primeros de los demás.
  const max = o.maxElementos ?? MAX_ELEMENTOS
  const fuera = elementos.filter((e) => e.estados.includes('fuera de vista'))
  const sobran = Math.max(0, elementos.length - max)
  const callados = new Set(sobran ? fuera.slice(Math.max(0, fuera.length - sobran)).map((e) => e.pid) : [])
  const lineas: string[] = []
  let texto = 0
  const maxTexto = o.maxTexto ?? MAX_TEXTO
  const pinta = (n: NodoPagina, prof: number) => {
    const sangria = ' '.repeat(prof)
    if (INTERACTIVOS.has(n.rol) && typeof n.pid === 'number') {
      const e = porPid.get(n.pid)
      if (e && !callados.has(e.pid)) lineas.push(sangria + lineaDeElemento(e))
      return
    }
    if (n.rol === 'texto' || n.rol === 'heading' || n.rol === 'img') {
      if (!o.todo && n.vista === false) return
      const t = n.nombre ?? ''
      if (!t || texto >= maxTexto) return
      const cabe = recorta(t, Math.min(400, maxTexto - texto + 1))
      texto += cabe.length
      lineas.push(sangria + (n.rol === 'heading' ? `${'#'.repeat(Math.min(6, n.nivel ?? 2))} ${cabe}` : n.rol === 'img' ? `[imagen: ${cabe}]` : cabe))
      return
    }
    // El texto que repite el nombre de un campo hermano (la etiqueta) no se pinta dos veces.
    const nombres = new Set((n.hijos ?? []).filter((h) => INTERACTIVOS.has(h.rol)).map((h) => norm(h.nombre ?? '')))
    const hijos = (n.hijos ?? []).filter((h) => !(h.rol === 'texto' && nombres.has(norm(h.nombre ?? ''))))
    const g = GRUPO[n.rol]
    if (g) {
      const antes = lineas.length
      lineas.push(`${sangria}[${g}${n.nombre ? ` «${recorta(n.nombre, 60)}»` : ''}${n.estados?.length ? ` (${n.estados.join(', ')})` : ''}]`)
      for (const h of hijos) pinta(h, prof + 1)
      if (lineas.length === antes + 1 && n.rol !== 'iframe' && n.rol !== 'dialog' && n.rol !== 'alertdialog') lineas.pop()   // un grupo vacío no dice nada
      return
    }
    for (const h of hijos) pinta(h, prof)
  }
  if (crudo.arbol) pinta(crudo.arbol, 0)
  const v = crudo.vista
  const cabecera = [`${crudo.titulo || '(sin título)'} — ${crudo.url}`]
  if (v.alto > v.v + 4) {
    const abajo = v.alto - (v.y + v.v), arriba = v.y
    cabecera.push(`(vista ${Math.round((100 * (v.y + v.v)) / v.alto)} % de la página${abajo > 4 ? '; hay más abajo' : ''}${arriba > 4 ? '; hay más arriba' : ''})`)
  }
  if (callados.size) lineas.push(`(y ${callados.size} elementos más fuera de vista: desplázate o pide la foto entera)`)
  return {
    doc: crudo.doc, url: crudo.url, titulo: crudo.titulo, elementos, formularios: formulariosDe(elementos),
    texto: [cabecera.join(' '), ...lineas].join('\n'), vista: v,
  }
}

/** Lo que vale el texto de la página entera para buscar en ella (comprobar_pagina, esperar): todo, sin recortar. */
export function textoPlano(crudo: Pick<CrudoPagina, 'arbol'>): string {
  const partes: string[] = []
  const ver = (n: NodoPagina) => {
    if (n.nombre && (n.rol === 'texto' || n.rol === 'heading' || INTERACTIVOS.has(n.rol))) partes.push(n.nombre)
    if (n.valor) partes.push(n.valor)
    for (const h of n.hijos ?? []) ver(h)
  }
  if (crudo.arbol) ver(crudo.arbol)
  return partes.join('\n')
}
