// El bucle del escritorio: captura → la IA propone una acción → permiso → se hace → captura. Para al cumplirse (la IA
// dice «hecho»), al tope de pasos, cuando la IA se rinde, cuando se corta la señal o cuando no das tu sí. Al final,
// si dijo «hecho» (o llegó al tope), una IA con visión de otra empresa juzga la captura final contra el objetivo, y el
// recibo cuenta lo que pasó de verdad: acciones, cuántas cambiaron algo, los objetivos y quién los juzgó.
// Sin Electron: la pantalla, la IA, el juez y el permiso llegan inyectados.
import { accionAPantalla, lineaDe } from './acciones'
import { resolverRef, textoArbol, conFoco } from './arbol'
import { permisoDe, type ContextoPermiso } from './permiso'
import type { Fichas, Proponedor } from './propuesta'
import { DEBE_CAMBIAR, veredictoPorTexto, type RastroEscritorio } from './rastro'
import type { AccionEscritorio, ClasePermiso, ElementoArbol, FinBucle, FotoArbol, Pantalla, PasoEscritorio, ResultadoUso, Tamano, Veredicto } from './tipos'

export type JuezEscritorio = { nombre: string; precio?: { entrada: number; salida: number }; juzgar(png: Uint8Array, objetivo: string, señal?: AbortSignal): Promise<{ veredicto: Veredicto; porque: string; fichas: Fichas }> }
export type DepsBucle = {
  pantalla: Pantalla
  proponer: Proponedor
  nombreModelo: string
  rastro: RastroEscritorio
  /** Lo que sabe la regla de permisos (se marca `declarada` en cuanto das tu sí a usar el escritorio). */
  contexto: Omit<ContextoPermiso, 'foco' | 'elemento'>
  pedirPermiso(c: { clase: ClasePermiso; motivo: string }): Promise<boolean>
  juez?: JuezEscritorio | null
  /** Leer el texto de una captura (tesseract, si está): comprueba `texto` sin depender de ninguna IA. */
  leerTexto?: ((png: Uint8Array) => Promise<string>) | null
  maxCaptura?: Tamano                    // a qué tamaño ve la IA la pantalla (de serie, 1024×768 como mucho)
  precio?: { entrada: number; salida: number }   // dólares por millón de fichas
  esperaTrasAccion?: number              // ms para que el programa pinte antes de la captura de después
  reloj?: () => number
  alPaso?(p: PasoEscritorio, png: Uint8Array): void
}

const MAX_RESPUESTAS_MALAS = 3
const dormir = (ms: number, señal?: AbortSignal) => new Promise<void>((r) => { const t = setTimeout(r, ms); señal?.addEventListener('abort', () => { clearTimeout(t); r() }, { once: true }) })

export async function usarEscritorio(o: { objetivo: string; texto?: string; maxPasos?: number; señal?: AbortSignal }, d: DepsBucle): Promise<ResultadoUso> {
  const reloj = d.reloj ?? Date.now
  const t0 = reloj()
  const maxPasos = Math.max(1, Math.min(50, o.maxPasos ?? 15))
  const max = d.maxCaptura ?? { ancho: 1024, alto: 768 }
  const fichas = { entrada: 0, salida: 0 }   // las de la IA que maneja; las del juez van aparte en el coste
  let costeJuez = 0
  const historial: string[] = []
  let llamadas = 0, malas = 0, hechas = 0
  let fin: FinBucle = 'tope', motivo = `llegó al tope de ${maxPasos} pasos`
  let cap = await d.pantalla.captura({ max })
  let zoom: Uint8Array | undefined

  for (let paso = 1; paso <= maxPasos; paso++) {
    if (o.señal?.aborted) { fin = 'parado'; motivo = 'se paró a petición'; break }
    const arbol: FotoArbol | null = await d.pantalla.arbol?.().catch(() => null) ?? null
    const escala = { pantalla: d.pantalla.tamano(), captura: { ancho: cap.ancho, alto: cap.alto } }
    let r
    try {
      r = await d.proponer({ objetivo: o.objetivo, png: cap.png, captura: escala.captura, historial: historial.slice(-12), paso, maxPasos,
        ...(arbol ? { arbol: textoArbol(arbol, escala) } : {}), ...(zoom ? { zoom } : {}) }, o.señal)
    } catch (e) {
      if (o.señal?.aborted) { fin = 'parado'; motivo = 'se paró a petición' } else { fin = 'error'; motivo = `la IA no contestó (${e instanceof Error ? e.message : String(e)})` }
      break
    }
    zoom = undefined
    llamadas++
    fichas.entrada += r.fichas.entrada; fichas.salida += r.fichas.salida
    if (!r.propuesta) {
      historial.push(`✗ respuesta no válida: ${r.error}`)
      if (++malas >= MAX_RESPUESTAS_MALAS) { fin = 'error'; motivo = `la IA contestó ${MAX_RESPUESTAS_MALAS} veces algo que no es una acción (${r.error})`; break }
      continue
    }
    malas = 0
    const p = r.propuesta
    if (p.tipo === 'hecho') { fin = 'cumplido'; motivo = p.porque || 'la IA dice que está hecho'; break }
    if (p.tipo === 'rendirse') { fin = 'rendido'; motivo = p.porque || 'la IA se rindió'; break }

    // de la captura (o de la ref) a la pantalla de verdad
    let a: AccionEscritorio = p.accion
    let elemento: ElementoArbol | null = null
    if (a.ref && (a.op === 'clic' || a.op === 'escribir')) {
      const rr = resolverRef(a.ref, arbol)
      if (!rr.ok) { historial.push(`✗ ${lineaDe(a)}: ${rr.error}`); continue }
      elemento = rr.elemento
      // escribir por ref: primero un clic para darle el foco (sin gestor de ventanas, el foco sigue al puntero)
      a = { ...a, x: rr.punto.x, y: rr.punto.y }
    } else {
      const t = accionAPantalla(a, escala.captura, escala.pantalla)
      if (!t.ok) { historial.push(`✗ ${lineaDe(a)}: ${t.error}`); continue }
      a = t.valor
    }

    // permiso: lo que no se hace nunca se le dice a la IA; lo que pregunta, a ti
    let dec = permisoDe(a, { ...d.contexto, foco: conFoco(arbol), elemento })
    if (dec.tipo === 'pregunta' && dec.clase === 'escritorio') {
      if (!(await d.pedirPermiso({ clase: dec.clase, motivo: dec.motivo }))) { fin = 'denegado'; motivo = 'no diste permiso para usar el escritorio aislado'; break }
      d.contexto.declarada = true
      dec = permisoDe(a, { ...d.contexto, foco: conFoco(arbol), elemento })
    }
    const sensible = dec.tipo === 'pregunta' && dec.clase === 'campo-sensible'
    const linea = lineaDe(a, { ocultarTexto: sensible })
    const guardada: AccionEscritorio = sensible && a.texto ? { ...a, texto: '•'.repeat([...a.texto].length) } : a
    if (dec.tipo === 'nunca') {
      const pz = d.rastro.anotar({ op: a.op, linea, accion: guardada, antes: cap.sha256, despues: cap.sha256, ok: false, ms: 0, nota: dec.motivo })
      d.alPaso?.(pz, cap.png)
      historial.push(`✗ ${linea}: ${dec.motivo}`)
      continue
    }
    if (dec.tipo === 'pregunta' && !(await d.pedirPermiso({ clase: dec.clase, motivo: dec.motivo }))) {
      const pz = d.rastro.anotar({ op: a.op, linea, accion: guardada, antes: cap.sha256, despues: cap.sha256, ok: false, ms: 0, nota: `sin tu permiso: ${dec.motivo}` })
      d.alPaso?.(pz, cap.png)
      fin = 'denegado'; motivo = `no diste permiso: ${dec.motivo}`
      break
    }

    // se hace, y se mira otra vez
    const antes = cap.sha256
    const ti = reloj()
    let ok = true, nota: string | undefined
    try {
      if (a.ref && a.op === 'escribir' && typeof a.x === 'number') await d.pantalla.accion({ op: 'clic', x: a.x, y: a.y })
      await d.pantalla.accion(a)
    } catch (e) { ok = false; nota = e instanceof Error ? e.message : String(e) }
    if (ok && a.op !== 'captura' && a.op !== 'esperar') await dormir(d.esperaTrasAccion ?? 300, o.señal)
    const ms = reloj() - ti
    if (a.op === 'captura' && a.zona) zoom = (await d.pantalla.captura({ zona: a.zona })).png
    cap = await d.pantalla.captura({ max })
    const pz = d.rastro.anotar({ op: a.op, linea, accion: guardada, antes, despues: cap.sha256, ok, ms, ...(nota ? { nota } : {}) })
    d.alPaso?.(pz, cap.png)
    if (ok) hechas++
    historial.push(`${!ok ? '✗' : !pz.cambio && DEBE_CAMBIAR.has(a.op) ? '·' : '✓'} ${linea}${nota ? `: ${nota}` : ''}`)
  }

  // el juez: otra empresa mira la captura final (solo si la IA dice que acabó o se le acabaron los pasos)
  let juez: string | undefined
  if ((fin === 'cumplido' || fin === 'tope') && d.juez && !o.señal?.aborted) {
    const j = await d.juez.juzgar(cap.png, o.objetivo, o.señal)
    if (d.juez.precio) costeJuez = (j.fichas.entrada * d.juez.precio.entrada + j.fichas.salida * d.juez.precio.salida) / 1e6
    juez = `${d.juez.nombre} (${j.fichas.entrada + j.fichas.salida} fichas)`
    const c = d.rastro.comprobado({ objetivo: o.objetivo, veredicto: j.veredicto, porque: j.porque, juez: d.juez.nombre, captura: cap.sha256 })
    d.alPaso?.(d.rastro.pasos[c.paso - 1], cap.png)
  }
  // y lo que tiene que leerse en la pantalla, por OCR: una prueba que no depende de ninguna IA
  if ((fin === 'cumplido' || fin === 'tope') && o.texto?.trim() && d.leerTexto && !o.señal?.aborted) {
    const leido = await d.leerTexto(cap.png).catch(() => '')
    const v = veredictoPorTexto(o.texto, leido)
    const c = d.rastro.comprobado({ objetivo: `se lee «${o.texto}»`, veredicto: v.veredicto, porque: v.porque, juez: 'tesseract', captura: cap.sha256 })
    d.alPaso?.(d.rastro.pasos[c.paso - 1], cap.png)
  }
  const recibo = d.rastro.recibo()
  if (fin === 'cumplido' && !d.juez && !recibo.objetivos.total) recibo.frase += ' No había una IA con visión de otra empresa para juzgarlo.'
  return {
    fin, motivo, pasos: hechas, recibo, fichas, llamadas, ms: reloj() - t0, modelo: d.nombreModelo,
    ...(juez ? { juez } : {}),
    ...(d.precio ? { coste: (fichas.entrada * d.precio.entrada + fichas.salida * d.precio.salida) / 1e6 + costeJuez } : {}),
  }
}
