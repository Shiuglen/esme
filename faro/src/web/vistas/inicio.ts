// La portada del Faro: qué es (una cuenta, no una nube que lea tu mente) y por dónde se sigue.
import type { Usuario } from '../../cuentas/usuarios.ts'
import { cabecera, html, pagina, type H } from './plantilla.ts'

export function inicio(d: { usuario: Usuario | null; establePublico: boolean; google?: boolean; apple?: boolean; github?: boolean; passkeys?: boolean }): H {
  const u = d.usuario
  const formas = [...(d.passkeys === false ? [] : ['Passkey']), 'un código por correo', ...(d.google ? ['Google'] : []), ...(d.apple ? ['Apple'] : []), ...(d.github ? ['GitHub'] : [])]
  const entrarCon = formas.length > 1 ? `${formas.slice(0, -1).join(', ')} o ${formas[formas.length - 1]}` : formas[0]
  return pagina({
    titulo: u ? 'Inicio' : 'Tu cuenta de Esme', usuario: u,
    cuerpo: u ? html`
${cabecera('', `Hola, ${u.nombre || u.correo}`, 'Desde aquí conectas tus Esme, descargas versiones y ves dónde estás dentro.')}
<div class="pila">
  <a class="boton boton-primario boton-ancho" href="/conectar">Conectar una Esme</a>
  <a class="boton boton-ancho" href="/descargas">Descargar Esme</a>
  <a class="boton boton-suave boton-ancho" href="/cuenta">Tu cuenta</a>
</div>` : html`
${cabecera('', 'Tu cuenta de Esme', 'Esme vive en tu equipo y su mente es tuya. La cuenta solo sirve para conectar tus Esme, recibir sus versiones y trabajar con tu equipo.')}
<div class="pila">
  <a class="boton boton-primario boton-ancho" href="/entrar">Entrar o crear tu cuenta</a>
  ${d.establePublico ? html`<a class="boton boton-ancho" href="/descargas">Descargar Esme</a>` : ''}
</div>
<ul class="promesas">
  <li><strong>Sin contraseñas.</strong> ${entrarCon}.</li>
  <li><strong>Versiones firmadas.</strong> Esme no instala nada que no lleve la firma del creador.</li>
  <li><strong>Tu mente no viaja.</strong> Aquí no hay ni un recuerdo tuyo: solo quién eres y dónde estás dentro.</li>
</ul>`,
  })
}
