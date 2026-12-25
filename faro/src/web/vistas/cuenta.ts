// Tu cuenta: quién eres, cómo entras, dónde estás dentro, qué canales ves, qué ha pasado y tus datos. Una sola
// página con secciones (y su índice), como las cuentas que la gente ya conoce: nada escondido tres menús más abajo.
import { VIDA_CEREMONIA_FUERA_MS, type Passkey } from '../../cuentas/passkeys.ts'
import { NOMBRES, type IdentidadEnlazada, type ProveedorId } from '../../cuentas/proveedores.ts'
import type { FilaRegistro } from '../../cuentas/registro.ts'
import { familiaDeAgente, type Sesion } from '../../cuentas/sesiones.ts'
import { canalesDe, type Usuario } from '../../cuentas/usuarios.ts'
import { ipAproximada } from '../http.ts'
import { aviso, cabecera, fecha, hace, html, NOMBRE_CANAL, NOMBRE_METODO, NOMBRE_PRODUCTO, NOMBRE_SISTEMA, pagina, type H } from './plantilla.ts'

/** Por qué no se añaden passkeys mientras el Faro vive en una dirección provisional (un *.ts.net, DuckDNS…). */
export const PASSKEYS_PARADAS = 'Por ahora se entra con un código por correo. Las passkeys se encienden cuando el Faro tenga su dominio propio: así no tendrás que rehacerlas.'

export type DatosCuenta = {
  usuario: Usuario
  sesionActual: string
  enModoSeguro: boolean
  passkeys: Passkey[]
  passkeysActivas?: boolean   // false: el Faro vive en una dirección provisional y no se añaden passkeys
  identidades: IdentidadEnlazada[]
  proveedores: ProveedorId[]
  sesiones: Sesion[]
  actividad: FilaRegistro[]
  ahora: number
  aviso?: { texto: string; tipo: 'bien' | 'mal' | 'info' } | null
}

const PAPEL: Record<string, string> = { creador: 'Creador', equipo: 'Equipo', probador: 'Probador', usuario: 'Usuario' }
const PLAN: Record<string, string> = { gratis: 'Gratis', colaborador: 'Colaborador', pro: 'Pro', equipo: 'Equipo' }

export function cuenta(d: DatosCuenta): H {
  const u = d.usuario
  return pagina({
    titulo: 'Tu cuenta', forma: 'ancha', usuario: u, aqui: 'cuenta',
    cuerpo: html`
${cabecera('', u.nombre || u.correo, html`${u.correo} · cuenta desde ${fecha(u.creada_en, true)}`)}
${d.aviso ? aviso(d.aviso.texto, d.aviso.tipo) : ''}
<div class="cuenta">
<nav class="indice" aria-label="Secciones">
  <a href="#perfil">Perfil</a><a href="#entrar">Cómo entras</a><a href="#sesiones">Dónde estás dentro</a>
  <a href="#canales">Tus canales</a><a href="#actividad">Actividad</a><a href="#datos">Tus datos</a>
</nav>
<div class="secciones">
${perfil(d)}
${entrar(d)}
${sesiones(d)}
${canales(u)}
${actividad(d)}
${datos(d)}
</div>
</div>`,
  })
}

function perfil(d: DatosCuenta): H {
  const u = d.usuario
  return html`<section id="perfil" class="tarjeta">
<h2>Perfil</h2>
<div class="perfil">
  ${u.avatar ? html`<img class="avatar" src="${u.avatar}" alt="" width="56" height="56" referrerpolicy="no-referrer">` : html`<span class="avatar avatar-letra" aria-hidden="true">${(u.nombre || u.correo).slice(0, 1).toUpperCase()}</span>`}
  <div>
    <p class="etiquetas"><span class="etiqueta">${PAPEL[u.papel]}</span><span class="etiqueta etiqueta-suave">Plan ${PLAN[u.plan]}</span></p>
    <p class="letra-pequena">El papel decide qué versiones ves; el plan, lo que incluye tu cuenta.</p>
  </div>
</div>
<form method="post" action="/cuenta/perfil" class="pila">
  <label class="campo"><span>Cómo te llamamos</span><input type="text" name="nombre" maxlength="80" value="${u.nombre}" autocomplete="name"></label>
  <label class="casilla"><input type="checkbox" name="avisos_producto" value="1"${u.avisos_producto ? html` checked` : ''}><span>Quiero que me escribáis cuando haya novedades grandes de Esme (pocas veces al año).</span></label>
  <div class="fila-botones"><button class="boton" type="submit">Guardar</button></div>
</form>
<div class="linea-dato"><div><p class="dato-titulo">Correo</p><p>${u.correo}</p></div><a class="boton boton-suave" href="/cuenta/correo">Cambiar</a></div>
</section>`
}

function entrar(d: DatosCuenta): H {
  return html`<section id="entrar" class="tarjeta">
<h2>Cómo entras</h2>
<p class="entradilla-seccion">Las passkeys son la forma más segura y rápida: viven en tu equipo o tu móvil, no se pueden copiar y no hay nada que te puedan robar por correo.</p>
<h3>Passkeys</h3>
${d.passkeys.length ? html`<ul class="lista">${d.passkeys.map((p) => html`<li class="fila">
  <div class="fila-texto">
    <form method="post" action="/cuenta/passkeys/${p.id}/nombre" class="renombrar"><input type="text" name="nombre" value="${p.nombre}" maxlength="60" aria-label="Nombre de la passkey"><button class="boton boton-suave boton-pequeno" type="submit">Guardar</button></form>
    <p class="letra-pequena">Añadida ${hace(p.creada_en, d.ahora)} · ${p.usada_en ? `usada ${hace(p.usada_en, d.ahora)}` : 'aún sin usar'}${p.respaldada ? ' · sincronizada en tus dispositivos' : ''}</p>
  </div>
  <form method="post" action="/cuenta/passkeys/${p.id}/borrar" data-confirmar="¿Borrar la passkey «${p.nombre}»? No podrás entrar con ella."><button class="boton boton-peligro boton-pequeno" type="submit">Borrar</button></form>
</li>`)}</ul>` : d.passkeysActivas === false ? '' : html`<p class="vacio">Aún no tienes ninguna. Añade una y la próxima vez entras con tu huella, tu cara o el PIN de tu equipo.</p>`}
${d.passkeysActivas === false
  ? html`<p class="vacio">${PASSKEYS_PARADAS}</p>`
  : html`<div class="fila-botones"><button class="boton boton-primario" type="button" data-passkey="anadir">Añadir una passkey</button></div>
<p class="error-js" data-error hidden></p>`}
<h3>Cuentas enlazadas</h3>
${d.identidades.length ? html`<p class="letra-pequena">Con cada una se entra sin código. Si no reconoces alguna, quítala.</p>` : ''}
<ul class="lista">
  ${d.identidades.map((i) => html`<li class="fila"><div class="fila-texto"><p>${NOMBRES[i.proveedor]}</p><p class="letra-pequena">${i.correo ? `${i.correo} · ` : ''}enlazada ${hace(i.creada_en, d.ahora)}</p></div>
  <form method="post" action="/cuenta/enlazadas/${i.proveedor}/${encodeURIComponent(i.sujeto)}/quitar" data-confirmar="¿Quitar esta cuenta de ${NOMBRES[i.proveedor]}? Ya no podrás entrar con ella."><button class="boton boton-peligro boton-pequeno" type="submit">Quitar</button></form></li>`)}
  <li class="fila"><div class="fila-texto"><p>Código por correo</p><p class="letra-pequena">Siempre disponible: te mandamos un código a ${d.usuario.correo}.</p></div></li>
</ul>
${d.proveedores.length ? html`<div class="fila-botones">${d.proveedores.map((p) => html`<form method="post" action="/cuenta/enlazar/${p}"><button class="boton boton-suave" type="submit">Enlazar ${NOMBRES[p]}</button></form>`)}</div>` : ''}
</section>`
}

export function nombreSesion(s: Sesion): string {
  if (s.tipo === 'web') { const n = familiaDeAgente(s.agente); return n[0].toUpperCase() + n.slice(1) }
  const edicion = s.edicion ? NOMBRE_PRODUCTO[s.edicion] ?? s.edicion : 'Esme'
  const sistema = s.sistema ? NOMBRE_SISTEMA[s.sistema] ?? s.sistema : null
  return `${edicion}${s.nombre ? ` en «${s.nombre}»` : ''}${sistema ? ` (${sistema})` : ''}`
}

function sesiones(d: DatosCuenta): H {
  const otras = d.sesiones.filter((s) => s.id !== d.sesionActual).length
  return html`<section id="sesiones" class="tarjeta">
<h2>Dónde estás dentro</h2>
<p class="entradilla-seccion">Cada navegador y cada Esme conectada. Si no reconoces una, ciérrala.</p>
<ul class="lista">${d.sesiones.map((s) => html`<li class="fila">
  <span class="icono-sesion icono-${s.tipo}" aria-hidden="true"></span>
  <div class="fila-texto">
    <p>${nombreSesion(s)}${s.id === d.sesionActual ? html` <span class="etiqueta etiqueta-viva">Esta</span>` : ''}</p>
    <p class="letra-pequena">${s.tipo === 'dispositivo' && s.version ? `versión ${s.version} · ` : ''}entró con ${NOMBRE_METODO[s.metodo] ?? s.metodo} ${hace(s.creada_en, d.ahora)} · activa ${hace(s.usada_en, d.ahora)}${s.ip ? ` · IP ${ipAproximada(s.ip)}` : ''}</p>
  </div>
  <form method="post" action="/cuenta/sesiones/${s.id}/cerrar"><button class="boton boton-suave boton-pequeno" type="submit">${s.id === d.sesionActual ? 'Salir' : 'Cerrar'}</button></form>
</li>`)}</ul>
${otras ? html`<form method="post" action="/cuenta/sesiones/cerrar-todas" data-confirmar="¿Cerrar las otras ${otras} sesiones? Las Esme conectadas tendrán que volver a conectarse."><button class="boton boton-suave" type="submit">Cerrar todas las demás (${otras})</button></form>` : ''}
</section>`
}

function canales(u: Usuario): H {
  return html`<section id="canales" class="tarjeta">
<h2>Tus canales</h2>
<p class="entradilla-seccion">Las versiones de Esme que puedes instalar y que te llegan como actualización.</p>
<ul class="lista">${canalesDe(u.papel).map((c) => html`<li class="fila"><div class="fila-texto"><p>${NOMBRE_PRODUCTO[c.producto]} · ${NOMBRE_CANAL[c.canal]}</p><p class="letra-pequena">${DESCRIPCION_CANAL[`${c.producto}/${c.canal}`]}</p></div></li>`)}</ul>
<div class="fila-botones"><a class="boton" href="/descargas">Descargar Esme</a><a class="boton boton-suave" href="/conectar">Conectar una Esme</a></div>
</section>`
}

const DESCRIPCION_CANAL: Record<string, string> = {
  'esme/estable': 'La versión de todos: probada y firmada.',
  'esme/beta': 'Lo nuevo un poco antes, para probarlo y contarnos qué falla.',
  'esme-dev/dev': 'Esme Dev: la edición de desarrollo, con lo último cada día. Se instala junto a la normal, con su propia mente.',
}

/** «2 passkeys y 1 cuenta enlazada (GitHub)»: lo que se quitó desde el servidor. */
export function accesosQuitados(d: Record<string, unknown>): string {
  const passkeys = Array.isArray(d.passkeys) ? d.passkeys.length : 0
  const enlazadas = Array.isArray(d.identidades) ? d.identidades.map((p) => NOMBRES[p as ProveedorId] ?? String(p)) : []
  return `${passkeys} ${passkeys === 1 ? 'passkey' : 'passkeys'} y ${enlazadas.length} ${enlazadas.length === 1 ? 'cuenta enlazada' : 'cuentas enlazadas'}${enlazadas.length ? ` (${enlazadas.join(', ')})` : ''}`
}

const QUE: Record<string, (d: Record<string, unknown>) => string> = {
  entro: (d) => `Entraste desde ${d.donde ?? 'un navegador'} con ${NOMBRE_METODO[String(d.metodo)] ?? d.metodo}`,
  entrada_fallida: () => 'Un intento de entrar falló',
  entradas_fallidas_resumidas: (d) => `${d.cuenta} intentos más de entrar fallaron en una hora`,
  cuenta_borrada: () => 'Se borró la cuenta',
  modo_seguro: (d) => `Abriste el modo seguro con ${d.via === 'passkey' ? 'tu passkey' : 'un código por correo'}`,
  modo_seguro_fallido: (d) => `Falló un intento de abrir el modo seguro con ${d.via === 'passkey' ? 'tu passkey' : 'un código por correo'}`,
  llave_api_creada: (d) => `Creaste la llave de publicar «${d.nombre}»`,
  llave_api_revocada: (d) => `Se revocó la llave de publicar ${d.nombre ? `«${d.nombre}»` : String(d.id ?? '')}`,
  version_recibida: (d) => `Subiste la versión ${d.version}`,
  version_salida: (d) => `La versión ${d.version} sale ${d.porcentaje === 100 ? 'a todos' : `al ${d.porcentaje} %`}`,
  version_detenida: () => 'Detuviste la salida de una versión',
  version_retirada: () => 'Retiraste una versión',
  version_frenada: () => 'El Faro detuvo una versión que estaba fallando',
  salio: () => 'Saliste',
  cuenta_creada: () => 'Se creó tu cuenta',
  perfil_cambiado: () => 'Cambiaste tu perfil',
  correo_cambiado: () => 'Cambiaste tu correo',
  passkey_anadida: (d) => `Añadiste la passkey «${d.nombre}»`,
  passkey_borrada: (d) => `Borraste la passkey «${d.nombre}»`,
  passkey_renombrada: (d) => (d.de !== undefined && d.a !== undefined ? `Cambiaste el nombre de la passkey «${d.de}» a «${d.a}»` : 'Cambiaste el nombre de una passkey'),
  identidad_enlazada: (d) => `Enlazaste ${NOMBRES[d.proveedor as ProveedorId] ?? d.proveedor}`,
  identidad_quitada: (d) => `Quitaste ${NOMBRES[d.proveedor as ProveedorId] ?? d.proveedor} de tus cuentas enlazadas`,
  codigo_parado: () => 'Se paró un día la entrada con código: hubo demasiados códigos fallados',
  sesion_cerrada: () => 'Se cerró una sesión',
  sesiones_cerradas: (d) => `Cerraste ${d.cerradas} sesiones`,
  dispositivo_conectado: (d) => `Conectaste ${d.edicion ? NOMBRE_PRODUCTO[String(d.edicion)] ?? d.edicion : 'Esme'}${d.sistema ? ` (${NOMBRE_SISTEMA[String(d.sistema)] ?? d.sistema})` : ''}`,
  dispositivo_denegado: () => 'Rechazaste conectar un dispositivo',
  refresco_reutilizado: () => 'Una Esme conectada se desconectó por seguridad (alguien reutilizó su llave)',
  papel_cambiado: (d) => `Tu papel pasó a ${PAPEL[String(d.papel)] ?? d.papel}`,
  plan_cambiado: (d) => `Tu plan pasó a ${PLAN[String(d.plan)] ?? d.plan}`,
  estado_cambiado: (d) => (d.estado === 'suspendida' ? 'Se suspendió tu cuenta' : 'Se reactivó tu cuenta'),
  invitacion_usada: () => 'Aceptaste una invitación',
  invitacion_creada: (d) => `Invitaste a ${d.correo}`,
  invitacion_anulada: (d) => `Se anuló la invitación a ${d.correo}`,
  datos_exportados: () => 'Descargaste tus datos',
  llave_jwt_rotada: () => 'Se rotó la llave de los tokens',
  accesos_quitados: (d) => `Se quitaron desde el servidor tus passkeys y cuentas enlazadas (${accesosQuitados(d)}) y se cerraron tus sesiones`,
}

export function textoEvento(f: FilaRegistro): string {
  let datos: Record<string, unknown> = {}
  try { datos = JSON.parse(f.datos) } catch { /* registro viejo */ }
  return (QUE[f.evento] ?? (() => f.evento.replace(/_/g, ' ')))(datos)
}

function actividad(d: DatosCuenta): H {
  return html`<section id="actividad" class="tarjeta">
<h2>Actividad</h2>
<p class="entradilla-seccion">Lo último que ha pasado en tu cuenta.</p>
<ol class="cronologia">${d.actividad.slice(0, 25).map((f) => html`<li><span>${textoEvento(f)}</span><span class="letra-pequena">${fecha(f.creado_en)}${f.ip ? ` · IP ${ipAproximada(f.ip)}` : ''}</span></li>`)}</ol>
</section>`
}

function datos(d: DatosCuenta): H {
  const creador = d.usuario.papel === 'creador'
  return html`<section id="datos" class="tarjeta">
<h2>Tus datos</h2>
<p class="entradilla-seccion">Aquí solo está tu cuenta: quién eres, cómo entras y dónde. Lo que recuerda tu Esme vive en tu equipo y nunca pasa por aquí.</p>
<div class="linea-dato"><div><p class="dato-titulo">Descargar tus datos</p><p class="letra-pequena">Todo lo que el Faro sabe de ti, en un fichero JSON.</p></div><a class="boton boton-suave" href="/cuenta/exportar">Descargar</a></div>
<div class="zona-peligro">
  <p class="dato-titulo">Borrar tu cuenta</p>
  ${creador ? html`<p class="letra-pequena">La cuenta del creador no se borra desde aquí.</p>` : html`<p class="letra-pequena">Se borran tu cuenta, tus passkeys y tus sesiones, y las Esme conectadas se desconectan. Tu mente no se toca. No se puede deshacer.</p>
  <form method="post" action="/cuenta/borrar" class="pila">
    <label class="campo"><span>Escribe tu correo para confirmarlo</span><input type="email" name="confirmar" required autocomplete="off" spellcheck="false"></label>
    <div class="fila-botones"><button class="boton boton-peligro" type="submit">Borrar mi cuenta para siempre</button></div>
  </form>`}
</div>
</section>`
}

export function cambiarCorreo(d: { usuario: Usuario; error?: string | null; paso: 'pedir' | 'codigo'; nuevo?: string }): H {
  return pagina({
    titulo: 'Cambiar tu correo', usuario: d.usuario, aqui: 'cuenta',
    cuerpo: d.paso === 'pedir' ? html`
${cabecera('', 'Cambiar tu correo', html`Ahora entras con <strong>${d.usuario.correo}</strong>. Te mandaremos un código al nuevo para comprobar que es tuyo.`)}
${aviso(d.error, 'mal')}
<form method="post" action="/cuenta/correo" class="pila">
  <label class="campo"><span>Correo nuevo</span><input type="email" name="nuevo" required maxlength="254" autocomplete="email" value="${d.nuevo ?? ''}"></label>
  <button class="boton boton-primario boton-ancho" type="submit">Mandar el código</button>
</form>
<p class="letra-pequena"><a href="/cuenta">Volver a tu cuenta</a></p>` : html`
${cabecera('', 'Escribe el código', `Te lo hemos mandado al correo nuevo. Vale ${Math.round(VIDA_CEREMONIA_FUERA_MS / 60_000)} minutos y un solo intento.`)}
${aviso(d.error, 'mal')}
<form method="post" action="/cuenta/correo/confirmar" class="pila">
  <label class="campo"><span>Código</span><input class="codigo" type="text" name="codigo" required inputmode="numeric" autocomplete="one-time-code" maxlength="7" autofocus placeholder="000000"></label>
  <button class="boton boton-primario boton-ancho" type="submit">Cambiar el correo</button>
</form>`,
  })
}
