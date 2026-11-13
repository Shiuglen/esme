// Entrar desde la app con un clic: la ficha de lo que pide entrar y sus dos botones. Lo que dice el equipo de sí mismo
// lo escribe quien hizo la petición, y se dice así. Aquí no hay código que comprobar: el código vuelve solo a este mismo
// equipo y sin el secreto de la app no sirve. Lo que sí importa es que la persona acabe de pulsar «Entrar» en su Esme.
import type { Autorizacion } from '../../cuentas/autorizacion.ts'
import type { Usuario } from '../../cuentas/usuarios.ts'
import { aviso, cabecera, html, NOMBRE_PRODUCTO, NOMBRE_SISTEMA, pagina, type H } from './plantilla.ts'

export function confirmar(d: { usuario: Usuario; a: Autorizacion; referencia: string }): H {
  const a = d.a
  const edicion = a.edicion ? NOMBRE_PRODUCTO[a.edicion] : 'Esme'
  const sistema = a.sistema ? NOMBRE_SISTEMA[a.sistema] : null
  const que = html`${edicion}${a.version ? ` ${a.version}` : ''}${sistema ? ` en ${sistema}` : ''}`
  return pagina({
    titulo: 'Entrar en Esme', usuario: d.usuario, aqui: 'conectar',
    cuerpo: html`
${cabecera('', `¿Entrar en ${edicion} con tu cuenta?`, html`Entrará como <strong>${d.usuario.correo}</strong>, recibirá las versiones de tus canales y podrá contarnos lo que falla.`)}
<dl class="ficha">
  <div><dt>Pide entrar</dt><dd>${que}${a.nombre ? html`, en el equipo <bdi>«${a.nombre}»</bdi>` : ''}</dd></div>
</dl>
<p class="aviso aviso-info">Apruébalo solo si acabas de pulsar «Entrar» en Esme, en este equipo.</p>
<form method="post" action="/autorizar" class="fila-botones fila-botones-ancha">
  <input type="hidden" name="request_uri" value="${d.referencia}">
  <button class="boton boton-suave" type="submit" name="decision" value="denegar">Ahora no</button>
  <button class="boton boton-primario" type="submit" name="decision" value="aprobar" autofocus>Entrar en Esme</button>
</form>
<p class="letra-pequena">El nombre, la versión y el sistema los dice la propia Esme. Puedes cerrar esta sesión cuando quieras desde tu cuenta, en Dispositivos.</p>`,
  })
}

/** La petición ya no existe: se usó, se dijo que no o caducó (dura diez minutos). */
export function noVale(d: { usuario: Usuario; motivo?: string }): H {
  return pagina({
    titulo: 'Entrar en Esme', usuario: d.usuario, aqui: 'conectar',
    cuerpo: html`
${cabecera('', 'Esta petición ya no vale', 'Se usó, se rechazó o pasaron más de diez minutos.')}
${aviso(d.motivo ?? 'Vuelve a Esme y pulsa «Entrar» otra vez: se abrirá una nueva.', d.motivo ? 'mal' : 'info')}`,
  })
}

/** El equipo dice ser algo que Esme no conoce: no se deja aprobar, solo decir que no (y la app se entera). */
export function noSeConoce(d: { usuario: Usuario; referencia: string; problema: string }): H {
  return pagina({
    titulo: 'Entrar en Esme', usuario: d.usuario, aqui: 'conectar',
    cuerpo: html`
${cabecera('', 'Ese equipo no puede entrar', 'Lo que dice de sí mismo no corresponde a ninguna Esme.')}
${aviso(`${d.problema} Si es tu Esme, actualízala y vuelve a entrar.`, 'mal')}
<form method="post" action="/autorizar" class="fila-botones fila-botones-ancha">
  <input type="hidden" name="request_uri" value="${d.referencia}">
  <button class="boton boton-suave" type="submit" name="decision" value="denegar">Rechazarlo</button>
</form>`,
  })
}
