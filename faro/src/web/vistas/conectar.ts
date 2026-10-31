// Conectar una Esme con tu cuenta (RFC 8628): escribes el código que te enseña la app, ves qué dispositivo es y lo
// apruebas. La página insiste en comparar el código: es la defensa contra quien te pase un código suyo.
import type { Pendiente } from '../../cuentas/dispositivo.ts'
import type { Usuario } from '../../cuentas/usuarios.ts'
import { ipAproximada } from '../http.ts'
import { aviso, cabecera, html, NOMBRE_PRODUCTO, NOMBRE_SISTEMA, pagina, type H } from './plantilla.ts'

export function pedirCodigo(d: { usuario: Usuario; error?: string | null; codigo?: string }): H {
  return pagina({
    titulo: 'Conectar Esme', usuario: d.usuario, aqui: 'conectar',
    cuerpo: html`
${cabecera('Conectar Esme', 'Escribe el código de tu Esme', 'Lo ves en Esme, en Ajustes › Cuenta › Conectar. Son ocho letras.')}
${aviso(d.error, 'mal')}
<form method="get" action="/conectar" class="pila">
  <label class="campo"><span>Código</span><input class="codigo codigo-letras" type="text" name="codigo" required maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" autofocus placeholder="BCDF-GHJK" value="${d.codigo ?? ''}"></label>
  <button class="boton boton-primario boton-ancho" type="submit">Seguir</button>
</form>`,
  })
}

export function confirmar(d: { usuario: Usuario; p: Pendiente; codigo: string }): H {
  const p = d.p
  const edicion = p.edicion ? NOMBRE_PRODUCTO[p.edicion] ?? p.edicion : 'Esme'
  const sistema = p.sistema ? NOMBRE_SISTEMA[p.sistema] ?? p.sistema : 'un sistema que no dice cuál'
  return pagina({
    titulo: 'Conectar Esme', usuario: d.usuario, aqui: 'conectar',
    cuerpo: html`
${cabecera('Conectar Esme', `¿Conectar ${edicion} con tu cuenta?`, html`Entrará como <strong>${d.usuario.correo}</strong> y recibirá las versiones de tus canales.`)}
<dl class="ficha">
  <div><dt>Qué</dt><dd>${edicion}${p.version ? ` ${p.version}` : ''}</dd></div>
  <div><dt>Dónde</dt><dd>${p.nombre ? `«${p.nombre}», ` : ''}${sistema}</dd></div>
  <div><dt>Desde</dt><dd>${p.ip ? `IP ${ipAproximada(p.ip)}` : 'una red desconocida'}</dd></div>
</dl>
<p class="codigo-grande" aria-label="Código">${d.codigo}</p>
<p class="aviso aviso-info">Comprueba que <strong>tu</strong> Esme enseña este mismo código. Si alguien te ha pasado un código o no lo pediste tú, recházalo.</p>
<form method="post" action="/conectar" class="fila-botones fila-botones-ancha">
  <input type="hidden" name="codigo" value="${d.codigo}">
  <button class="boton boton-suave" type="submit" name="decision" value="denegar">No, no soy yo</button>
  <button class="boton boton-primario" type="submit" name="decision" value="aprobar">Sí, conectar</button>
</form>`,
  })
}
