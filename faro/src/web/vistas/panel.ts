// El panel del creador: cuánta gente hay y qué usa (cifras), las personas con su papel y su plan, las invitaciones,
// las versiones con su tirada, el buzón, el registro y las llaves de publicar.
import type { Cifras } from '../../cifras/cifras.ts'
import type { Invitacion } from '../../cuentas/invitaciones.ts'
import { NOMBRE_PAPEL } from '../../cuentas/invitaciones.ts'
import type { LlaveApi } from '../../cuentas/llaves-api.ts'
import type { Config } from '../../config.ts'
import { ACTOR_FRENO, ACTOR_LINEA, DELICADOS, DELICADOS_DEL_CREADOR, EVENTOS, type Evento, type FilaPanel, type VistaRegistro } from '../../cuentas/registro.ts'
import { GRAVES, type Grupo } from '../../fallos/fallos.ts'
import { PAPELES, PLANES, type Usuario } from '../../cuentas/usuarios.ts'
import type { OpinionConAutor } from '../../opiniones/opiniones.ts'
import type { Fichero, Version } from '../../versiones/versiones.ts'
import { accesosQuitados, textoEvento } from './cuenta.ts'
import { aviso, cabecera, fecha, hace, html, NOMBRE_CANAL, NOMBRE_METODO, NOMBRE_PRODUCTO, NOMBRE_SISTEMA, pagina, raw, tamano, type H } from './plantilla.ts'

export type Pestana = 'cifras' | 'personas' | 'invitaciones' | 'versiones' | 'buzon' | 'fallos' | 'registro' | 'llaves'
const PESTANAS: [Pestana, string, string][] = [
  ['cifras', 'Cifras', '/panel'], ['personas', 'Personas', '/panel/personas'], ['invitaciones', 'Invitaciones', '/panel/invitaciones'],
  ['versiones', 'Versiones', '/panel/versiones'], ['buzon', 'Buzón', '/panel/buzon'], ['fallos', 'Fallos', '/panel/fallos'], ['registro', 'Registro', '/panel/registro'], ['llaves', 'Llaves', '/panel/llaves'],
]

type Base = { usuario: Usuario; aviso?: { texto: string; tipo: 'bien' | 'mal' | 'info' } | null; ahora: number }

function marco(b: Base, aqui: Pestana, titulo: string, cuerpo: H, extra?: { buzon?: number; fallos?: number }): H {
  const contador = (id: Pestana) => { const k = id === 'buzon' || id === 'fallos' ? extra?.[id] : 0; return k ? html` <span class="contador">${k}</span>` : '' }
  return pagina({
    titulo, forma: 'panel', usuario: b.usuario, aqui: 'panel',
    cuerpo: html`
${cabecera('', titulo)}
<nav class="pestanas" aria-label="Panel">${PESTANAS.map(([id, texto, ruta]) => html`<a href="${ruta}"${id === aqui ? raw(' aria-current="page"') : ''}>${texto}${contador(id)}</a>`)}</nav>
${b.aviso ? aviso(b.aviso.texto, b.aviso.tipo) : ''}
${cuerpo}`,
  })
}

const N = new Intl.NumberFormat('es-ES')
const n = (x: number) => N.format(x)

// ——— Cifras ———

export function cifras(b: Base & { c: Cifras }): H {
  const c = b.c
  const tiles: [string, number, string][] = [
    ['Cuentas', c.cuentas, `${n(c.nuevas7)} ${c.nuevas7 === 1 ? 'nueva' : 'nuevas'} en 7 días`],
    ['Activas hoy', c.activas1, `${n(c.activas7)} en 7 días · ${n(c.activas30)} en 30`],
    ['Instalaciones activas', c.instalaciones30, `${n(c.instalaciones7)} en los últimos 7 días`],
    ['Esme conectadas', c.dispositivosConectados, 'sesiones de la app abiertas'],
    ['Buzón', c.opinionesNuevas, 'opiniones sin leer'],
    ['Fallos', c.fallosNuevos, 'sin mirar'],
  ]
  return marco(b, 'cifras', 'Cifras', html`
<div class="tiles">${tiles.map(([etiqueta, valor, nota]) => html`<div class="tile"><p class="tile-etiqueta">${etiqueta}</p><p class="tile-valor">${n(valor)}</p><p class="tile-nota">${nota}</p></div>`)}</div>
<section class="tarjeta">
  <h2>Altas por día</h2>
  <p class="entradilla-seccion">Cuentas nuevas en los últimos 30 días (UTC).</p>
  ${columnas(c.altasPorDia)}
  <details class="tabla-datos"><summary>Ver como tabla</summary>${tabla(['Día', 'Altas'], c.altasPorDia.map((d) => [d.dia, n(d.n)]))}</details>
</section>
<div class="rejilla-2">
  <section class="tarjeta"><h2>Por papel</h2>${barras(c.porPapel.map((x) => ({ etiqueta: NOMBRE_PAPEL[x.papel as keyof typeof NOMBRE_PAPEL] ?? x.papel, n: x.n })))}</section>
  <section class="tarjeta"><h2>Por plan</h2>${barras(c.porPlan.map((x) => ({ etiqueta: x.plan, n: x.n })))}</section>
  <section class="tarjeta"><h2>Instalaciones por versión</h2><p class="entradilla-seccion">Activas en 30 días.</p>${barras(c.porVersion.map((x) => ({ etiqueta: `${NOMBRE_PRODUCTO[x.producto] ?? x.producto} ${x.version}`, n: x.n })))}</section>
  <section class="tarjeta"><h2>Instalaciones por sistema</h2><p class="entradilla-seccion">Activas en 30 días.</p>${barras(c.porSistema.map((x) => ({ etiqueta: NOMBRE_SISTEMA[x.sistema] ?? x.sistema, n: x.n })))}</section>
</div>`, { buzon: c.opinionesNuevas, fallos: c.fallosNuevos })
}

/** Columnas de una sola serie: ≤ 24 px, punta redondeada de 4 px y base recta, 2 px de aire, rejilla de 1 px. */
function columnas(datos: { dia: string; n: number }[]): H {
  if (!datos.some((d) => d.n > 0)) return html`<p class="vacio">Aún no hay altas en estos días.</p>`
  const W = 720, H = 200, izq = 36, abajo = 22, arriba = 18
  const max = Math.max(...datos.map((d) => d.n))
  const paso = max <= 5 ? 1 : max <= 10 ? 2 : max <= 50 ? 10 : max <= 100 ? 20 : Math.pow(10, Math.floor(Math.log10(max)))
  const tope = Math.ceil(max / paso) * paso
  const y = (v: number) => arriba + (H - arriba - abajo) * (1 - v / tope)
  const banda = (W - izq) / datos.length
  const ancho = Math.min(24, banda - 2)
  const marcas: string[] = []
  for (let v = 0; v <= tope; v += paso) marcas.push(`<line class="rejilla" x1="${izq}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text class="eje" x="${izq - 8}" y="${y(v) + 4}" text-anchor="end">${N.format(v)}</text>`)
  const imax = datos.findIndex((d) => d.n === max)
  const barras = datos.map((d, i) => {
    const x = izq + banda * i + (banda - ancho) / 2, base = y(0), cima = y(d.n), r = Math.min(4, (base - cima) / 2)
    const forma = d.n > 0 ? `<path class="columna" d="M${x} ${base}V${cima + r}Q${x} ${cima} ${x + r} ${cima}H${x + ancho - r}Q${x + ancho} ${cima} ${x + ancho} ${cima + r}V${base}Z"/>` : ''
    const etiqueta = i === imax ? `<text class="valor" x="${x + ancho / 2}" y="${cima - 6}" text-anchor="middle">${N.format(d.n)}</text>` : ''
    const fechaCorta = d.dia.slice(8, 10) + '/' + d.dia.slice(5, 7)
    const eje = i % 5 === 0 || i === datos.length - 1 ? `<text class="eje" x="${x + ancho / 2}" y="${H - 6}" text-anchor="middle">${fechaCorta}</text>` : ''
    return `<g class="punto"><rect class="diana" x="${izq + banda * i}" y="${arriba}" width="${banda}" height="${H - arriba - abajo}"/>${forma}<title>${fechaCorta}: ${N.format(d.n)} ${d.n === 1 ? 'alta' : 'altas'}</title>${etiqueta}${eje}</g>`
  }).join('')
  return raw(`<svg class="grafica" viewBox="0 0 ${W} ${H}" role="img" aria-label="Altas por día en los últimos ${datos.length} días; el máximo fue ${N.format(max)}">${marcas.join('')}${barras}</svg>`)
}

/** Barras horizontales con su número al final: de mayor a menor, un solo tono (es magnitud, no identidad). */
function barras(datos: { etiqueta: string; n: number }[]): H {
  if (!datos.length) return html`<p class="vacio">Sin datos todavía.</p>`
  const max = Math.max(...datos.map((d) => d.n), 1)
  const total = datos.reduce((s, d) => s + d.n, 0)
  const ordenados = [...datos].sort((a, b) => b.n - a.n)
  return html`<ul class="barras">${ordenados.map((d) => html`<li title="${d.etiqueta}: ${n(d.n)} (${Math.round((d.n / Math.max(total, 1)) * 100)} %)">
  <span class="barra-etiqueta">${d.etiqueta}</span>
  ${pista(d.n / max)}
  <span class="barra-valor">${n(d.n)}</span>
</li>`)}</ul>`
}

/** Una pista con su relleno, en SVG (la CSP no deja estilos en línea): base recta y punta redondeada de 4 px. */
function pista(fraccion: number): H {
  const pct = Math.max(0, Math.min(100, fraccion * 100))
  if (!pct) return raw('<svg class="pista" width="100%" height="8" aria-hidden="true"><rect class="pista-fondo" width="100%" height="8" rx="4"/></svg>')
  return raw(`<svg class="pista" width="100%" height="8" aria-hidden="true"><rect class="pista-fondo" width="100%" height="8" rx="4"/><rect class="pista-relleno" width="${pct.toFixed(2)}%" height="8" rx="4"/><rect class="pista-relleno" width="${Math.min(4, pct).toFixed(2)}${pct < 4 ? '%' : ''}" height="8"/></svg>`)
}

const tabla = (cabeza: string[], filas: (string | H)[][]): H =>
  html`<table class="tabla"><thead><tr>${cabeza.map((c) => html`<th scope="col">${c}</th>`)}</tr></thead><tbody>${filas.map((f) => html`<tr>${f.map((x) => html`<td>${x}</td>`)}</tr>`)}</tbody></table>`

// ——— Personas ———

export function personas(b: Base & { lista: (Usuario & { dispositivos: number })[]; q: string; total: number }): H {
  return marco(b, 'personas', 'Personas', html`
<form method="get" action="/panel/personas" class="buscador"><input type="search" name="q" value="${b.q}" placeholder="Buscar por correo o nombre" aria-label="Buscar"><button class="boton boton-suave" type="submit">Buscar</button></form>
<p class="letra-pequena">${b.q ? `${n(b.lista.length)} de ${n(b.total)} cuentas` : `${n(b.total)} cuentas`}. El papel decide qué canales ve cada persona; Esme Dev solo la ven el equipo y tú.</p>
<div class="tabla-envoltura"><table class="tabla tabla-personas">
<thead><tr><th scope="col">Persona</th><th scope="col">Alta</th><th scope="col">Última vez</th><th scope="col">Esme</th><th scope="col">Papel, plan y estado</th></tr></thead>
<tbody>${b.lista.map((u) => html`<tr>
  <td><p>${u.nombre}</p><p class="letra-pequena">${u.correo}</p></td>
  <td>${fecha(u.creada_en, true)}</td>
  <td>${hace(u.ultima_vez, b.ahora)}</td>
  <td>${n(u.dispositivos)}</td>
  <td>${u.papel === 'creador' ? html`<span class="etiqueta">Creador</span><p class="letra-pequena">Un creador solo se quita o se suspende en el servidor: <code>faro quitar-creador --correo ${u.correo}</code> o <code>faro suspender</code>.</p>` : html`<form method="post" action="/panel/personas/${u.id}" class="fila-formulario">
    <select name="papel" aria-label="Papel">${PAPELES.filter((p) => p !== 'creador').map((p) => html`<option value="${p}"${p === u.papel ? raw(' selected') : ''}>${NOMBRE_PAPEL[p]}</option>`)}</select>
    <select name="plan" aria-label="Plan">${PLANES.map((p) => html`<option value="${p}"${p === u.plan ? raw(' selected') : ''}>${p}</option>`)}</select>
    <select name="estado" aria-label="Estado"><option value="activa"${u.estado === 'activa' ? raw(' selected') : ''}>activa</option><option value="suspendida"${u.estado === 'suspendida' ? raw(' selected') : ''}>suspendida</option></select>
    <button class="boton boton-suave boton-pequeno" type="submit">Guardar</button>
  </form>`}</td>
</tr>`)}</tbody></table></div>`)
}

// ——— Invitaciones ———

export function invitaciones(b: Base & { lista: Invitacion[] }): H {
  const estado = (i: Invitacion) => (i.usada_en ? `usada ${hace(i.usada_en, b.ahora)}` : i.anulada_en ? `anulada ${hace(i.anulada_en, b.ahora)}`
    : b.ahora >= i.expira_en ? 'caducada' : `pendiente (caduca ${hace(i.expira_en, b.ahora).replace('hace ', 'en ')})`)
  const pendiente = (i: Invitacion) => !i.usada_en && !i.anulada_en && b.ahora < i.expira_en
  const anular = (i: Invitacion) => (pendiente(i)
    ? html`<form method="post" action="/panel/invitaciones/${i.id}/anular" data-confirmar="¿Anular la invitación a ${i.correo}? El enlace dejará de servir."><button class="boton boton-peligro boton-pequeno" type="submit">Anular</button></form>`
    : '')
  return marco(b, 'invitaciones', 'Invitaciones', html`
<section class="tarjeta">
  <h2>Invitar a alguien</h2>
  <p class="entradilla-seccion">Le llega un correo con un enlace de un solo uso (7 días). Si ya tiene cuenta, sube de papel; nunca baja.</p>
  <form method="post" action="/panel/invitaciones" class="pila">
    <div class="rejilla-2">
      <label class="campo"><span>Correo</span><input type="email" name="correo" required maxlength="254"></label>
      <label class="campo"><span>Entra como</span><select name="papel"><option value="equipo">parte del equipo (ve Esme Dev)</option><option value="probador">probador (ve la beta)</option><option value="usuario">usuario</option></select></label>
    </div>
    <label class="campo"><span>Nota (opcional)</span><input type="text" name="nota" maxlength="300" placeholder="Para que pruebes el Taller nuevo"></label>
    <div class="fila-botones"><button class="boton boton-primario" type="submit">Mandar la invitación</button></div>
  </form>
</section>
<section class="tarjeta"><h2>Mandadas</h2>
${b.lista.length ? tabla(['Para', 'Papel', 'Cuándo', 'Estado'], b.lista.map((i) => [i.correo, NOMBRE_PAPEL[i.papel], fecha(i.creada_en), html`<p>${estado(i)}</p>${anular(i)}`])) : html`<p class="vacio">Aún no has invitado a nadie.</p>`}
</section>`)
}

// ——— Versiones ———

type Salud = { conFallos: number; activas: number }
type VersionPanel = Version & { ficheros: Fichero[]; salud?: Salud | null }

/** «1 de 4 instalaciones con fallos graves en 48 h»: lo mismo que mira el freno. */
const lineaSalud = (s: Salud, freno: Config['freno']) => html`<p class="letra-pequena${s.conFallos ? ' salud-con-fallos' : ''}">${n(s.conFallos)} de ${n(s.activas)} ${s.activas === 1 ? 'instalación' : 'instalaciones'} con fallos graves en 48 h${freno.minimo ? ` · el freno salta con ${n(freno.minimo)} y el ${freno.porcentaje} %` : ' · el freno está apagado'}${s.conFallos ? html` · <a href="/panel/fallos">ver los fallos</a>` : ''}</p>`

export function versiones(b: Base & { lista: VersionPanel[]; freno: Config['freno'] }): H {
  const grupos = new Map<string, VersionPanel[]>()
  for (const v of b.lista) grupos.set(`${v.producto}/${v.canal}`, [...(grupos.get(`${v.producto}/${v.canal}`) ?? []), v])
  const ESTADO: Record<string, string> = { subiendo: 'subiendo ficheros', lista: 'lista para salir', saliendo: 'saliendo', completa: 'publicada', detenida: 'detenida', retirada: 'retirada' }
  return marco(b, 'versiones', 'Versiones', html`
<p class="letra-pequena">Se publican con <code>node scripts/esme-versiones.mjs publicar</code> y salen poco a poco: cada instalación cae siempre del mismo lado de la tirada. Detener frena a quien aún no la tiene; retirar la quita de todas partes.</p>
${grupos.size ? [...grupos].map(([clave, vs]) => {
    const [producto, canal] = clave.split('/')
    return html`<section class="tarjeta"><h2>${NOMBRE_PRODUCTO[producto] ?? producto} · ${NOMBRE_CANAL[canal] ?? canal}</h2>
<ul class="lista">${vs.map((v) => html`<li class="fila fila-version">
  <div class="fila-texto">
    <p><strong>${v.version}</strong> <span class="etiqueta ${v.estado === 'saliendo' || v.estado === 'completa' ? 'etiqueta-viva' : 'etiqueta-suave'}">${ESTADO[v.estado]}${v.estado === 'saliendo' ? ` al ${v.porcentaje} %` : ''}</span></p>
    <p class="letra-pequena">serie ${v.serie} · ${v.ficheros.length} ficheros (${tamano(v.ficheros.reduce((s, f) => s + f.tamano, 0))}) · subida ${hace(v.creada_en, b.ahora)}${v.ficheros.some((f) => !f.recibido) ? ` · faltan ${v.ficheros.filter((f) => !f.recibido).length}` : ''}</p>
    ${v.estado === 'saliendo' ? html`<div class="tirada" title="${v.porcentaje} % de las instalaciones">${pista(v.porcentaje / 100)}</div>` : ''}
    ${v.salud ? lineaSalud(v.salud, b.freno) : ''}
  </div>
  <div class="acciones">
    ${['lista', 'saliendo', 'detenida'].includes(v.estado) ? html`<form method="post" action="/panel/versiones/${v.id}/salida" class="fila-formulario">
      <select name="porcentaje" aria-label="Porcentaje">${[1, 5, 10, 25, 50, 100].filter((p) => p > (v.estado === 'saliendo' ? v.porcentaje : 0) || v.estado !== 'saliendo').map((p) => html`<option value="${p}">${p === 100 ? 'a todos' : `al ${p} %`}</option>`)}</select>
      <button class="boton boton-pequeno" type="submit">${v.estado === 'detenida' ? 'Reanudar' : v.estado === 'lista' ? 'Sacar' : 'Ampliar'}</button>
    </form>` : ''}
    ${v.estado === 'saliendo' || v.estado === 'completa' ? html`<form method="post" action="/panel/versiones/${v.id}/detener"><button class="boton boton-suave boton-pequeno" type="submit">Detener</button></form>` : ''}
    ${v.estado !== 'retirada' ? html`<form method="post" action="/panel/versiones/${v.id}/retirar" data-confirmar="¿Retirar la ${v.version}? Nadie más podrá descargarla ni actualizar a ella."><button class="boton boton-peligro boton-pequeno" type="submit">Retirar</button></form>` : ''}
  </div>
</li>`)}</ul></section>`
  }) : html`<section class="tarjeta"><p class="vacio">Aún no hay versiones. Crea una llave de publicar (pestaña Llaves) y usa el script.</p></section>`}`)
}

// ——— Buzón ———

export function buzon(b: Base & { lista: OpinionConAutor[] }): H {
  const TIPO: Record<string, string> = { fallo: 'Fallo', idea: 'Idea', otro: 'Otra cosa' }
  return marco(b, 'buzon', 'Buzón', html`
${b.lista.length ? html`<ul class="lista buzon">${b.lista.map((o) => html`<li class="fila opinion opinion-${o.estado}">
  <div class="fila-texto">
    <p><span class="etiqueta ${o.tipo === 'fallo' ? 'etiqueta-alerta' : 'etiqueta-suave'}">${TIPO[o.tipo]}</span> <span class="letra-pequena">${o.nombre ?? 'Cuenta borrada'}${o.correo ? ` · ${o.correo}` : ''} · ${hace(o.creada_en, b.ahora)}${o.version ? ` · ${NOMBRE_PRODUCTO[o.edicion ?? 'esme'] ?? o.edicion} ${o.version}` : ''}${o.sistema ? ` · ${NOMBRE_SISTEMA[o.sistema] ?? o.sistema}` : ''}</span></p>
    <p class="opinion-texto">${o.texto}</p>
  </div>
  <form method="post" action="/panel/buzon/${o.id}" class="fila-formulario">
    ${o.estado !== 'vista' ? html`<button class="boton boton-suave boton-pequeno" type="submit" name="estado" value="vista">Vista</button>` : ''}
    ${o.estado !== 'resuelta' ? html`<button class="boton boton-pequeno" type="submit" name="estado" value="resuelta">Resuelta</button>` : html`<button class="boton boton-suave boton-pequeno" type="submit" name="estado" value="nueva">Reabrir</button>`}
  </form>
</li>`)}</ul>` : html`<section class="tarjeta"><p class="vacio">El buzón está vacío. Lo que la gente cuente desde Esme llegará aquí.</p></section>`}`, { buzon: b.lista.filter((o) => o.estado === 'nueva').length })
}

// ——— Fallos ———

const NOMBRE_PROCESO: Record<string, string> = { principal: 'App', ventana: 'Ventana', cerebro: 'Mente', nativo: 'Caída nativa', gpu: 'GPU', otro: 'Otro proceso' }
const NOMBRE_TIPO: Record<string, string> = { excepcion: 'excepción', promesa: 'promesa sin atender', caida: 'se cayó', cuelgue: 'se colgó', salida: 'salió con error', arranque: 'no llegó a arrancar' }
const NOMBRE_ESTADO_FALLO: Record<string, string> = { nuevo: 'nuevo', visto: 'visto', resuelto: 'resuelto' }

export function fallos(b: Base & { lista: Grupo[]; freno: Config['freno'] }): H {
  const grave = (g: Grupo) => GRAVES.tipos.includes(g.tipo) && GRAVES.procesos.includes(g.proceso)
  const versiones = (g: Grupo) => g.versiones.slice(0, 4).join(', ') + (g.versiones.length > 4 ? ` y ${g.versiones.length - 4} más` : '')
  const dev = (g: Grupo) => (g.productos.includes('esme-dev') ? `${g.productos.length > 1 ? 'Esme y Esme Dev' : 'Esme Dev'} ` : '')
  return marco(b, 'fallos', 'Fallos', html`
<p class="letra-pequena">Lo que Esme cuenta cuando algo falla, agrupado: el mismo fallo en muchas instalaciones es una sola fila. Llega sin nada que diga de quién es ni de qué carpeta: la app tapa los secretos y las rutas de casa antes de mandarlo. ${b.freno.minimo
    ? `Los graves (Esme se cierra, no arranca o su mente se cae) detienen solos una versión que está saliendo si caen ${b.freno.minimo} instalaciones y el ${b.freno.porcentaje} % de las que la tienen.`
    : 'El freno automático está apagado (FARO_FRENO_MINIMO=0).'}</p>
${b.lista.length ? html`<ul class="lista buzon">${b.lista.map((g) => html`<li class="fila opinion opinion-${g.estado === 'resuelto' ? 'resuelta' : g.estado}">
  <div class="fila-texto">
    <p><span class="etiqueta ${grave(g) ? 'etiqueta-alerta' : 'etiqueta-suave'}">${NOMBRE_PROCESO[g.proceso] ?? g.proceso} · ${NOMBRE_TIPO[g.tipo] ?? g.tipo}</span> <span class="etiqueta etiqueta-suave">${NOMBRE_ESTADO_FALLO[g.estado]}</span></p>
    <p class="opinion-texto">${g.mensaje}</p>
    <p class="letra-pequena">${n(g.veces)} ${g.veces === 1 ? 'vez' : 'veces'} · ${n(g.instalaciones)} ${g.instalaciones === 1 ? 'instalación' : 'instalaciones'} · ${dev(g)}${versiones(g)} · ${g.sistemas.map((s) => NOMBRE_SISTEMA[s] ?? (s === 'otro' ? 'otro sistema' : s)).join(', ')} · la última, ${hace(g.ultima, b.ahora)}${g.tras_actualizar ? ' · tras actualizar' : ''}</p>
    ${g.pila ? html`<details class="pila"><summary>La pila</summary><pre>${g.pila}</pre></details>` : ''}
  </div>
  <form method="post" action="/panel/fallos/${g.huella}" class="fila-formulario">
    ${g.estado === 'nuevo' ? html`<button class="boton boton-suave boton-pequeno" type="submit" name="estado" value="visto">Visto</button>` : ''}
    ${g.estado !== 'resuelto' ? html`<button class="boton boton-pequeno" type="submit" name="estado" value="resuelto">Resuelto</button>` : html`<button class="boton boton-suave boton-pequeno" type="submit" name="estado" value="nuevo">Reabrir</button>`}
  </form>
</li>`)}</ul>` : html`<section class="tarjeta"><p class="vacio">Ningún fallo todavía. Cuando Esme falle en algún sitio y quien la usa lo mande, llegará aquí.</p></section>`}`, { fallos: b.lista.filter((g) => g.estado === 'nuevo').length })
}

// ——— Registro ———

const NOMBRE_EVENTO: Record<Evento, string> = {
  entro: 'Entrar', entrada_fallida: 'Entrada fallida', entradas_fallidas_resumidas: 'Entradas fallidas (resumen)', salio: 'Salir', cuenta_creada: 'Cuenta creada', cuenta_borrada: 'Cuenta borrada',
  perfil_cambiado: 'Perfil', correo_cambiado: 'Correo cambiado', passkey_anadida: 'Passkey añadida', passkey_borrada: 'Passkey borrada', passkey_renombrada: 'Passkey renombrada',
  identidad_enlazada: 'Google, Apple o GitHub enlazado', identidad_quitada: 'Google, Apple o GitHub quitado', codigo_parado: 'Entrada con código parada', sesion_cerrada: 'Sesión cerrada', sesiones_cerradas: 'Sesiones cerradas',
  dispositivo_conectado: 'Esme conectada', dispositivo_denegado: 'Esme rechazada', refresco_reutilizado: 'Refresco reutilizado',
  modo_seguro: 'Modo seguro', modo_seguro_fallido: 'Modo seguro fallido', papel_cambiado: 'Papel', plan_cambiado: 'Plan',
  estado_cambiado: 'Suspender o reactivar', invitacion_creada: 'Invitación mandada', invitacion_usada: 'Invitación aceptada', invitacion_anulada: 'Invitación anulada',
  llave_api_creada: 'Llave de publicar creada', llave_api_revocada: 'Llave de publicar revocada', version_recibida: 'Versión subida',
  version_salida: 'Tirada de una versión', version_detenida: 'Versión detenida', version_retirada: 'Versión retirada',
  datos_exportados: 'Datos descargados', llave_jwt_rotada: 'Llave de los tokens rotada', accesos_quitados: 'Passkeys y cuentas enlazadas quitadas',
  version_frenada: 'Versión frenada por fallos',
}

const PAPEL_PANEL: Record<string, string> = { creador: 'Creador', equipo: 'Equipo', probador: 'Probador', usuario: 'Usuario' }
const conQue = (via: unknown) => (via === 'passkey' ? 'su passkey' : 'un código por correo')

// En el panel, el registro se lee en tercera persona: quién lo hizo y a quién van en sus columnas.
const QUE_PANEL: Partial<Record<Evento, (d: Record<string, unknown>, f: FilaPanel) => string>> = {
  entro: (d) => `Entró desde ${d.donde ?? 'un navegador'} con ${NOMBRE_METODO[String(d.metodo)] ?? d.metodo}`,
  entradas_fallidas_resumidas: (d) => `${d.cuenta} entradas fallidas más en esa hora (de ${fecha(Number(d.desde))} a ${fecha(Number(d.hasta))}), sin anotar una a una`,
  modo_seguro: (d) => `Abrió el modo seguro con ${conQue(d.via)}`,
  modo_seguro_fallido: (d) => `Intentó abrir el modo seguro con ${conQue(d.via)} y falló`,
  papel_cambiado: (d) => `Papel: ${PAPEL_PANEL[String(d.papel)] ?? d.papel}`,
  plan_cambiado: (d) => `Plan: ${d.plan}`,
  estado_cambiado: (d) => (d.estado === 'suspendida' ? 'Cuenta suspendida (y todas sus sesiones cerradas)' : 'Cuenta reactivada'),
  invitacion_creada: (d) => `Invitó a ${d.correo} como ${NOMBRE_PAPEL[d.papel as keyof typeof NOMBRE_PAPEL] ?? d.papel}`,
  invitacion_usada: (d) => `Aceptó una invitación como ${NOMBRE_PAPEL[d.papel as keyof typeof NOMBRE_PAPEL] ?? d.papel}`,
  invitacion_anulada: (d) => `Anuló la invitación a ${d.correo} como ${NOMBRE_PAPEL[d.papel as keyof typeof NOMBRE_PAPEL] ?? d.papel}`,
  passkey_anadida: (d) => `Añadió la passkey «${d.nombre}»`,
  passkey_renombrada: (d) => (d.de !== undefined && d.a !== undefined ? `Cambió el nombre de la passkey «${d.de}» a «${d.a}»` : 'Cambió el nombre de una passkey'),
  passkey_borrada: (d) => `Borró la passkey «${d.nombre}»`,
  correo_cambiado: (d) => (d.de && d.a ? `Cambió el correo de ${d.de} a ${d.a}` : 'Cambió el correo'),
  accesos_quitados: (d) => `Le quitó ${accesosQuitados(d)} y cerró ${d.sesiones ?? 0} ${d.sesiones === 1 ? 'sesión' : 'sesiones'}`,
  llave_api_creada: (d) => `Creó la llave de publicar «${d.nombre}»`,
  llave_api_revocada: (d) => `Revocó la llave de publicar ${d.nombre ? `«${d.nombre}» (${d.id})` : d.id}`,
  version_recibida: (d) => `Subió la ${d.version} (${NOMBRE_PRODUCTO[String(d.producto)] ?? d.producto}, ${NOMBRE_CANAL[String(d.canal)] ?? d.canal})`,
  version_salida: (d) => `La ${d.version} (${NOMBRE_CANAL[String(d.canal)] ?? d.canal}) sale ${d.porcentaje === 100 ? 'a todos' : `al ${d.porcentaje} %`}`,
  version_detenida: (d, f) => `Detuvo la ${f.version_nombre ?? d.id}`,
  version_retirada: (d, f) => `Retiró la ${f.version_nombre ?? d.id}`,
  version_frenada: (d, f) => `Frenó la ${f.version_nombre ?? d.version} (${NOMBRE_CANAL[String(d.canal)] ?? d.canal}): ${d.con_fallos} de ${d.activas} instalaciones con fallos graves en 48 h`,
}

function textoPanel(f: FilaPanel): string {
  const que = QUE_PANEL[f.evento]
  if (!que) return textoEvento(f)
  let datos: Record<string, unknown> = {}
  try { datos = JSON.parse(f.datos) } catch { /* registro viejo */ }
  return que(datos, f)
}

/** Quién lo hizo: el correo de quien actuó, qué llave de publicar o la línea de órdenes del servidor. Solo cuenta el
 * actor que se anotó: la IP la puede escribir quien llama (X-Forwarded-For) y no dice nada de quién fue. */
function quienActuo(f: FilaPanel): string {
  if (f.actor_id === ACTOR_LINEA) return 'línea de órdenes'
  if (f.actor_id === ACTOR_FRENO) return 'el Faro (freno automático)'
  if (f.actor_id?.startsWith('llave:')) return `llave ${f.llave_nombre ? `«${f.llave_nombre}» ` : ''}(${f.actor_id.slice(6)})`
  return f.actor_correo ?? (f.actor_id ? 'cuenta borrada' : '—')
}

export function registro(b: Base & { lista: FilaPanel[]; ver: VistaRegistro; evento: Evento | null; antes: number | null; siguiente: number | null }): H {
  // Las páginas siguen con la misma vista y el mismo filtro.
  const url = (antes: number | null) => {
    const q = new URLSearchParams()
    if (b.ver === 'todo') q.set('ver', 'todo')
    if (b.evento) q.set('evento', b.evento)
    if (antes) q.set('antes', String(antes))
    return `/panel/registro${q.size ? `?${q}` : ''}`
  }
  const eventos = b.ver === 'delicado' ? [...DELICADOS, ...DELICADOS_DEL_CREADOR] : EVENTOS
  const opcion = (e: Evento) => html`<option value="${e}"${e === b.evento ? raw(' selected') : ''}>${NOMBRE_EVENTO[e]}</option>`
  return marco(b, 'registro', 'Registro', html`
<form method="get" action="/panel/registro" class="fila-formulario buscador">
  <select name="ver" aria-label="Qué ver"><option value="delicado"${b.ver === 'delicado' ? raw(' selected') : ''}>Lo delicado</option><option value="todo"${b.ver === 'todo' ? raw(' selected') : ''}>Todo</option></select>
  <select name="evento" aria-label="Qué pasó"><option value="">Cualquier cosa</option>${[...eventos].sort((x, y) => NOMBRE_EVENTO[x].localeCompare(NOMBRE_EVENTO[y], 'es')).map(opcion)}</select>
  <button class="boton boton-suave boton-pequeno" type="submit">Ver</button>
</form>
<p class="letra-pequena">${b.ver === 'delicado'
    ? 'Papeles, planes, cuentas suspendidas, invitaciones, versiones y llaves, y lo que pasa en la cuenta de un creador (también si después dejó de serlo): quién entra, quién abre el modo seguro, sus passkeys. Las entradas fallidas sin cuenta no salen aquí, así que no pueden tapar nada.'
    : 'Todo lo que ha pasado en el Faro, de lo más nuevo a lo más viejo.'} Nunca guarda códigos ni secretos.</p>
${b.lista.length ? html`<div class="tabla-envoltura">${tabla(['Cuándo', 'Quién lo hizo', 'A quién', 'Qué', 'IP'], b.lista.map((f) => [
    fecha(f.creado_en), quienActuo(f), f.afectado ?? (f.usuario_id ? 'cuenta borrada' : '—'), textoPanel(f), f.actor_id === ACTOR_LINEA && f.ip === ACTOR_LINEA ? 'servidor' : f.ip ?? '—',
  ]))}</div>` : html`<p class="vacio">${b.antes ? 'No hay nada más antiguo.' : 'Aún no hay nada aquí.'}</p>`}
${b.antes || b.siguiente ? html`<div class="fila-botones">${b.antes ? html`<a class="boton boton-suave boton-pequeno" href="${url(null)}">Lo más nuevo</a>` : ''}${b.siguiente ? html`<a class="boton boton-suave boton-pequeno" href="${url(b.siguiente)}">Más antiguos</a>` : ''}</div>` : ''}`)
}

// ——— Llaves de publicar ———

export function llavesApi(b: Base & { lista: LlaveApi[]; nueva?: string | null }): H {
  return marco(b, 'llaves', 'Llaves de publicar', html`
${b.nueva ? html`<section class="tarjeta tarjeta-destacada">
  <h2>Tu llave nueva</h2>
  <p class="entradilla-seccion">Cópiala ahora: no se vuelve a enseñar. Va en la variable <code>FARO_LLAVE</code> del script (o en un secreto de GitHub Actions), nunca en el repositorio.</p>
  <div class="copiable"><code id="llave-nueva">${b.nueva}</code><button class="boton boton-pequeno" type="button" data-copiar="#llave-nueva">Copiar</button></div>
</section>` : ''}
<section class="tarjeta">
  <h2>Crear una llave</h2>
  <p class="entradilla-seccion">Una llave solo puede subir versiones y mover su tirada. Lo que es auténtico lo decide tu firma: con una llave robada no se puede fabricar una versión que Esme instale.</p>
  <form method="post" action="/panel/llaves" class="fila-formulario"><input type="text" name="nombre" required maxlength="60" placeholder="GitHub Actions" aria-label="Nombre de la llave"><button class="boton boton-primario" type="submit">Crear</button></form>
</section>
<section class="tarjeta"><h2>Tus llaves</h2>
${b.lista.length ? html`<ul class="lista">${b.lista.map((l) => html`<li class="fila">
  <div class="fila-texto"><p>${l.nombre}${l.revocada_en ? html` <span class="etiqueta etiqueta-suave">revocada</span>` : ''}</p><p class="letra-pequena">creada ${hace(l.creada_en, b.ahora)} · ${l.usada_en ? `usada ${hace(l.usada_en, b.ahora)}` : 'sin usar'}</p></div>
  ${l.revocada_en ? '' : html`<form method="post" action="/panel/llaves/${l.id}/revocar" data-confirmar="¿Revocar «${l.nombre}»? Lo que la use dejará de poder publicar."><button class="boton boton-peligro boton-pequeno" type="submit">Revocar</button></form>`}
</li>`)}</ul>` : html`<p class="vacio">Ninguna todavía.</p>`}
</section>`)
}
