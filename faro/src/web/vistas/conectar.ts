// Conectar una Esme con tu cuenta (RFC 8628): escribes el código que te enseña la app, ves qué dispositivo es y lo
// apruebas. Un código que llega ya puesto en un enlace no se da por bueno: lo escribe la persona, mirando su Esme. Es
// la defensa contra quien te pase un código suyo (§5.4 del RFC). La ficha separa lo que dice el equipo de sí mismo
// (lo escribe quien pidió el código) de lo que ve el Faro (la IP y la hora), y avisa si el código se pidió desde otra red
// (si una IP es IPv4 y la otra IPv6, no se pueden comparar, y lo dice sin alarma).
import type { Pendiente } from '../../cuentas/dispositivo.ts'
import type { Usuario } from '../../cuentas/usuarios.ts'
import { compararRedes, ipAproximada } from '../http.ts'
import { aviso, cabecera, fecha, html, NOMBRE_PRODUCTO, NOMBRE_SISTEMA, pagina, type H } from './plantilla.ts'

export function pedirCodigo(d: { usuario: Usuario; error?: string | null; codigo?: string; delEnlace?: boolean }): H {
  return pagina({
    titulo: 'Conectar Esme', usuario: d.usuario, aqui: 'conectar',
    cuerpo: html`
${cabecera('', 'Escribe el código de tu Esme', 'Lo ves en Esme, en Ajustes › Cuenta › Conectar. Son ocho letras.')}
${aviso(d.error, 'mal')}
${d.delEnlace ? aviso(html`Mira tu Esme y escríbelo tú. Así sabemos que el equipo que vas a conectar es el tuyo y no el de otra persona. Si alguien te ha pasado un código, no lo escribas.`, 'info') : ''}
<form method="post" action="/conectar" class="pila">
  <label class="campo"><span>Código</span><input class="codigo codigo-letras" type="text" name="codigo" required maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" autofocus placeholder="BCDF-GHJK" value="${d.codigo ?? ''}"></label>
  <button class="boton boton-primario boton-ancho" type="submit">Seguir</button>
</form>`,
  })
}

export function confirmar(d: { usuario: Usuario; p: Pendiente; codigo: string; ipNavegador: string | null }): H {
  const p = d.p
  // Edición y sistema ya vienen validados (si no, la página es la de noSeConoce): aquí solo se traducen.
  const edicion = p.edicion ? NOMBRE_PRODUCTO[p.edicion] : 'Esme'
  const sistema = p.sistema ? NOMBRE_SISTEMA[p.sistema] : null
  const ipPedido = ipAproximada(p.ip), ipAqui = ipAproximada(d.ipNavegador)
  const redes = compararRedes(p.ip, d.ipNavegador)
  const dice = html`${p.nombre ? html`Dice llamarse <bdi>«${p.nombre}»</bdi> y ser ` : 'Dice ser '}${edicion}${p.version ? ` ${p.version}` : ''}${sistema ? ` en ${sistema}` : ''}.`
  return pagina({
    titulo: 'Conectar Esme', usuario: d.usuario, aqui: 'conectar',
    cuerpo: html`
${cabecera('', '¿Conectar este equipo con tu cuenta?', html`Entrará como <strong>${d.usuario.correo}</strong> y recibirá las versiones de tus canales.`)}
${redes === 'otra' ? aviso(`Este código se pidió desde otra red (IP ${ipPedido}), no desde la de este navegador (IP ${ipAqui}). Si tu Esme está en este mismo equipo o en tu casa, no lo apruebes: puede ser el equipo de otra persona.`, 'mal') : ''}
${redes === 'otra-familia' ? aviso(`El código se pidió desde la IP ${ipPedido} y este navegador usa la IP ${ipAqui}. No se puede saber si es la misma red: una es IPv4 y la otra IPv6, algo normal en muchas casas.`, 'info') : ''}
<dl class="ficha">
  <div><dt>El equipo</dt><dd>${dice}</dd></div>
  <div><dt>Lo pidió</dt><dd>${ipPedido ? `desde la IP ${ipPedido}` : 'desde una red desconocida'}, el ${fecha(p.creado_en)}</dd></div>
</dl>
<p class="letra-pequena">El nombre, la versión y el sistema los escribe el propio equipo. La IP y la hora las ve el Faro.</p>
<p class="codigo-grande" aria-label="Código">${d.codigo}</p>
<p class="aviso aviso-info">Comprueba que <strong>tu</strong> Esme enseña este mismo código. Si alguien te ha pasado un código o no lo pediste tú, recházalo.</p>
<form method="post" action="/conectar" class="fila-botones fila-botones-ancha">
  <input type="hidden" name="codigo" value="${d.codigo}">
  <button class="boton boton-suave" type="submit" name="decision" value="denegar">No, no soy yo</button>
  <button class="boton boton-primario" type="submit" name="decision" value="aprobar">Sí, conectar</button>
</form>`,
  })
}

/** El código es bueno, pero el equipo dice ser algo que Esme no conoce: no se enseña lo que dice ni se deja aprobar. */
export function noSeConoce(d: { usuario: Usuario; codigo: string; problema: string }): H {
  return pagina({
    titulo: 'Conectar Esme', usuario: d.usuario, aqui: 'conectar',
    cuerpo: html`
${cabecera('', 'Ese equipo no se puede conectar', 'Lo que dice de sí mismo no corresponde a ninguna Esme.')}
${aviso(`${d.problema} Si es tu Esme, actualízala y pide otro código. Si no lo pediste tú, recházalo.`, 'mal')}
<form method="post" action="/conectar" class="fila-botones fila-botones-ancha">
  <input type="hidden" name="codigo" value="${d.codigo}">
  <button class="boton boton-suave" type="submit" name="decision" value="denegar">Rechazarlo</button>
</form>`,
  })
}
