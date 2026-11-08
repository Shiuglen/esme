// Las páginas de entrar: la puerta (Google, Apple, GitHub, correo y passkey), el código, el enlace del correo, volver a
// demostrar quién eres y la invitación. Todas son la misma ventana estrecha con una sola cosa que hacer.
import type { ProveedorId } from '../../cuentas/proveedores.ts'
import { NOMBRES } from '../../cuentas/proveedores.ts'
import { aviso, cabecera, html, pagina, raw, siguienteOculto, type H } from './plantilla.ts'
import type { Usuario } from '../../cuentas/usuarios.ts'

const ICONO: Record<ProveedorId, H> = {
  google: raw('<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8l4-3.1Z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z"/></svg>'),
  apple: raw('<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>'),
  github: raw('<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .5a11.5 11.5 0 0 0-3.6 22.4c.6.1.8-.3.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.9 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.2c0 .3.2.7.8.6A11.5 11.5 0 0 0 12 .5Z"/></svg>'),
}

const PASSKEY = raw('<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M2.5 20c.6-3.6 3.3-6 6.5-6 1.4 0 2.6.4 3.7 1.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="17.5" cy="13.5" r="2.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M17.5 16.1V22m0-2.4h1.9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>')

export type DatosEntrar = { siguiente: string | null; proveedores: ProveedorId[]; error?: string | null; info?: string | null; correo?: string; passkeys?: boolean }

export function entrar(d: DatosEntrar): H {
  const tras = d.siguiente ? `?siguiente=${encodeURIComponent(d.siguiente)}` : ''
  return pagina({
    titulo: 'Entrar',
    cuerpo: html`
${cabecera('', 'Entra en Esme', 'Una cuenta para tus dispositivos, tus versiones y tu equipo. Si aún no tienes, se crea al entrar.')}
${aviso(d.error, 'mal')}${aviso(d.info, 'info')}
<div class="pila">
  ${d.proveedores.length ? html`<div class="pila-proveedores">${d.proveedores.map((p) => html`<a class="boton boton-ancho boton-proveedor boton-${p}" href="/entrar/${p}${tras}">${ICONO[p]}<span>Continuar con ${NOMBRES[p]}</span></a>`)}</div>
  <div class="separador"><span>o con tu correo</span></div>` : ''}
  <form method="post" action="/entrar/correo" class="pila">
    ${siguienteOculto(d.siguiente)}
    <label class="campo"><span>Correo</span>
      <input type="email" name="correo" required maxlength="254" autocomplete="username webauthn" inputmode="email" autocapitalize="none" spellcheck="false" placeholder="tu@correo.com" value="${d.correo ?? ''}" data-autofill-passkey>
    </label>
    <button class="boton ${d.proveedores.length ? '' : 'boton-primario '}boton-ancho" type="submit">Mandarme un código</button>
  </form>
  <div class="separador"><span>o si ya tienes una</span></div>
  ${d.passkeys === false ? '' : html`<button class="boton boton-suave boton-ancho" type="button" data-passkey="entrar" data-siguiente="${d.siguiente ?? ''}">${PASSKEY}<span>Entrar con una passkey</span></button>`}
  <p class="error-js" data-error hidden></p>
</div>
<p class="letra-pequena">Sin contraseñas: entras con tu cuenta de ${d.proveedores.length ? `${listaNombres(d.proveedores)}, ` : ''}un código que te llega al correo${d.passkeys === false ? '' : ' o una passkey de tu equipo'}. No mandamos nada más que lo que pidas.</p>`,
  })
}

const listaNombres = (ps: ProveedorId[]) => ps.length < 2 ? NOMBRES[ps[0]] : `${ps.slice(0, -1).map((p) => NOMBRES[p]).join(', ')} o ${NOMBRES[ps.at(-1)!]}`

export function codigo(d: { correo: string; siguiente: string | null; error?: string | null; accion: string; titulo?: string }): H {
  return pagina({
    titulo: 'Tu código',
    cuerpo: html`
${cabecera('Mira tu correo', d.titulo ?? 'Escribe tu código', html`Te hemos mandado un código de 6 cifras a <strong>${d.correo}</strong>. Vale 10 minutos.`)}
${aviso(d.error, 'mal')}
<form method="post" action="${d.accion}" class="pila">
  ${siguienteOculto(d.siguiente)}
  <label class="campo"><span>Código</span>
    <input class="codigo" type="text" name="codigo" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" autofocus placeholder="000000">
  </label>
  <button class="boton boton-primario boton-ancho" type="submit">Entrar</button>
</form>
<p class="letra-pequena">¿No te llega? Mira en el correo no deseado, o <a href="/entrar${d.siguiente ? `?siguiente=${encodeURIComponent(d.siguiente)}` : ''}">pide otro</a>. En el mismo correo tienes un botón para entrar sin escribir nada.</p>`,
  })
}

export function confirmarEnlace(d: { correo: string; token: string }): H {
  return pagina({
    titulo: 'Entrar',
    cuerpo: html`
${cabecera('Enlace del correo', '¿Entramos?', html`Vas a entrar en Esme como <strong>${d.correo}</strong>.`)}
<form method="post" action="/entrar/enlace" class="pila">
  <input type="hidden" name="t" value="${d.token}">
  <button class="boton boton-primario boton-ancho" type="submit">Entrar como ${d.correo}</button>
</form>
<p class="letra-pequena">Te lo preguntamos antes de entrar porque algunos programas de correo abren los enlaces solos para revisarlos. Si no pediste entrar, cierra esta página.</p>`,
  })
}

export function mensaje(d: { titulo: string; antes: string; texto: string | H; boton?: { texto: string; url: string }; usuario?: Usuario | null; tipo?: 'bien' | 'mal' | 'info'; destello?: boolean }): H {
  return pagina({
    titulo: d.titulo, usuario: d.usuario, destello: d.destello,
    cuerpo: html`
${cabecera(d.antes, d.titulo)}
${aviso(d.texto, d.tipo ?? 'info')}
${d.boton ? html`<p><a class="boton boton-primario boton-ancho" href="${d.boton.url}">${d.boton.texto}</a></p>` : ''}`,
  })
}

export function reautenticar(d: { usuario: Usuario; siguiente: string | null; tienePasskeys: boolean; error?: string | null }): H {
  return pagina({
    titulo: 'Confirma que eres tú', usuario: d.usuario,
    cuerpo: html`
${cabecera('Modo seguro', 'Confirma que eres tú', 'Lo que vas a hacer es delicado. Demuéstralo una vez y tienes 10 minutos para todo lo delicado.')}
${aviso(d.error, 'mal')}
<div class="pila">
  ${d.tienePasskeys ? html`<button class="boton boton-primario boton-ancho" type="button" data-passkey="reautenticar" data-siguiente="${d.siguiente ?? ''}">${PASSKEY}<span>Con mi passkey</span></button>
  <p class="error-js" data-error hidden></p>
  <div class="separador"><span>o</span></div>` : ''}
  <form method="post" action="/reautenticar/correo" class="pila">
    ${siguienteOculto(d.siguiente)}
    <button class="boton ${d.tienePasskeys ? '' : 'boton-primario'} boton-ancho" type="submit">Mandarme un código a ${d.usuario.correo}</button>
  </form>
</div>`,
  })
}

export function invitacion(d: { quien: string; papel: string; nota: string; correo: string; token: string; usuario?: Usuario | null; passkeys?: boolean }): H {
  const otra = d.usuario && d.usuario.correo !== d.correo
  return pagina({
    titulo: 'Tu invitación', usuario: d.usuario,
    cuerpo: html`
${cabecera('Invitación', `${d.quien} te invita a Esme`, html`Entrarás como <strong>${d.papel}</strong> con <strong>${d.correo}</strong>.`)}
${d.nota ? html`<blockquote class="nota">${d.nota}</blockquote>` : ''}
${otra ? aviso(html`Ahora estás dentro como ${d.usuario!.correo}. Al aceptar, saldrás de esa cuenta y entrarás con ${d.correo}.`, 'info') : ''}
<form method="post" action="/invitacion/${d.token}" class="pila">
  <button class="boton boton-primario boton-ancho" type="submit">Aceptar y entrar</button>
</form>
<p class="letra-pequena">La invitación vale para una sola vez.${d.passkeys === false ? ' Después entras con un código que te llega al correo.' : ' Después podrás añadir una passkey para entrar sin códigos.'}</p>`,
  })
}
