// El cartero del Faro: los correos de la cuenta (el código para entrar, el aviso de un dispositivo nuevo, la
// invitación). Sin píxeles de seguimiento ni enlaces de rastreo. En desarrollo, «consola»: los escribe en el registro
// del proceso y los guarda en memoria (las pruebas los leen de ahí). En producción, SMTP (cualquier proveedor).
import nodemailer from 'nodemailer'

export type Carta = { para: string; asunto: string; texto: string; html: string }
export type Cartero = { enviar(c: Carta): Promise<void> }

export function carteroConsola(escribir: (s: string) => void = (s) => console.log(s)): Cartero & { buzon: Carta[] } {
  const buzon: Carta[] = []
  return {
    buzon,
    async enviar(c) {
      buzon.push(c)
      escribir(`[correo] para ${c.para} · ${c.asunto}\n${c.texto}\n`)
    },
  }
}

/** Lo que se espera a un servidor de correo que no contesta (nodemailer espera, de serie, 2 minutos a conectar y 10 a
 *  que el socket diga algo): quien pide su código no puede quedarse colgado tanto. La dirección puede cambiarlos
 *  (?connectionTimeout=…). */
const ESPERAS_SMTP = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 }

export function carteroSmtp(url: string, remitente: string): Cartero {
  const t = nodemailer.createTransport({ url, ...ESPERAS_SMTP })
  return { async enviar(c) { await t.sendMail({ from: remitente, to: c.para, subject: c.asunto, text: c.texto, html: c.html }) } }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)

/** Una carta sencilla: un título, unas frases y, si hay, un botón. El texto plano dice lo mismo. */
function carta(para: string, asunto: string, p: { titulo: string; frases: string[]; destacado?: string; boton?: { texto: string; url: string }; pie?: string }): Carta {
  const texto = [p.titulo, '', ...(p.destacado ? [p.destacado, ''] : []), ...p.frases, ...(p.boton ? ['', `${p.boton.texto}: ${p.boton.url}`] : []), ...(p.pie ? ['', p.pie] : [])].join('\n')
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f4f1ea;font-family:Georgia,'Newsreader',serif;color:#1d1b18">
<div style="max-width:480px;margin:0 auto;padding:40px 28px">
<p style="font:600 13px/1 system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#6f6a60;margin:0 0 28px">Esme</p>
<h1 style="font-weight:500;font-size:26px;line-height:1.25;margin:0 0 18px">${esc(p.titulo)}</h1>
${p.destacado ? `<p style="font:600 34px/1.1 ui-monospace,Menlo,monospace;letter-spacing:.18em;margin:8px 0 22px">${esc(p.destacado)}</p>` : ''}
${p.frases.map((f) => `<p style="font:16px/1.6 system-ui,sans-serif;margin:0 0 12px;color:#3b3833">${esc(f)}</p>`).join('\n')}
${p.boton ? `<p style="margin:26px 0"><a href="${esc(p.boton.url)}" style="display:inline-block;background:#1d1b18;color:#f4f1ea;text-decoration:none;font:600 15px/1 system-ui,sans-serif;padding:14px 22px;border-radius:10px">${esc(p.boton.texto)}</a></p>` : ''}
${p.pie ? `<p style="font:13px/1.55 system-ui,sans-serif;color:#7a756b;margin:28px 0 0">${esc(p.pie)}</p>` : ''}
</div></body></html>`
  return { para, asunto, texto, html }
}

export const cartas = {
  codigo: (para: string, codigo: string, enlace: string) => carta(para, `Tu código de Esme: ${codigo}`, {
    titulo: 'Tu código para entrar en Esme', destacado: codigo,
    frases: ['Escríbelo donde te lo pidieron, o entra directamente con el botón. Vale 10 minutos y una sola vez.'],
    boton: { texto: 'Entrar en Esme', url: enlace },
    pie: 'Si no lo pediste tú, no hagas nada: sin el código nadie puede entrar.',
  }),
  dispositivoNuevo: (para: string, donde: string, cuando: string, ip: string | null, cuenta: string) => carta(para, 'Nuevo inicio de sesión en tu cuenta de Esme', {
    titulo: 'Alguien ha entrado en tu cuenta', frases: [`Desde ${donde}, el ${cuando}${ip ? ` (IP ${ip})` : ''}.`, 'Si fuiste tú, no tienes que hacer nada.'],
    boton: { texto: 'Revisar mis dispositivos', url: cuenta },
    pie: 'Si no fuiste tú, cierra esa sesión desde tu cuenta y añade una passkey.',
  }),
  passkeyNueva: (para: string, nombre: string, cuenta: string) => carta(para, 'Se ha añadido una passkey a tu cuenta de Esme', {
    titulo: 'Nueva passkey en tu cuenta', frases: [`«${nombre}» ya puede entrar en tu cuenta.`],
    boton: { texto: 'Ver mis passkeys', url: cuenta }, pie: 'Si no fuiste tú, bórrala desde tu cuenta y cierra tus sesiones.',
  }),
  identidadEnlazada: (para: string, proveedor: string, correo: string | null, cuenta: string) => carta(para, `Se ha enlazado ${proveedor} a tu cuenta de Esme`, {
    titulo: `${proveedor} ya puede entrar en tu cuenta`,
    frases: [`Una cuenta de ${proveedor}${correo ? ` (${correo})` : ''} se ha enlazado a tu cuenta de Esme. Con ella se entra sin código.`],
    boton: { texto: 'Ver mis cuentas enlazadas', url: cuenta }, pie: 'Si no fuiste tú, quítala desde tu cuenta y cierra tus sesiones.',
  }),
  codigoParado: (para: string) => carta(para, 'Hemos parado la entrada con código en Esme', {
    titulo: 'Demasiados códigos fallados', frases: [
      'Alguien ha escrito mal muchas veces el código para entrar en Esme con este correo. Por seguridad, durante un día no se puede entrar con código.',
      'Tú puedes seguir entrando con el enlace de los correos de entrada o con una passkey.',
    ],
    pie: 'Si fuiste tú, no tienes que hacer nada. Si no, nadie ha entrado: mientras dure, el código no se puede adivinar.',
  }),
  invitacion: (para: string, quien: string, papel: string, enlace: string, nota: string) => carta(para, `${quien} te invita a Esme`, {
    titulo: `${quien} te invita a Esme`, frases: [`Entrarás como ${papel}.`, ...(nota ? [`«${nota}»`] : []), 'La invitación vale 7 días.'],
    boton: { texto: 'Aceptar la invitación', url: enlace },
  }),
  cambioCorreo: (para: string, codigo: string, vidaMs: number) => carta(para, `Confirma tu nuevo correo de Esme: ${codigo}`, {
    titulo: 'Confirma tu nuevo correo', destacado: codigo, frases: [`Escribe este código en tu cuenta de Esme para cambiar tu correo a esta dirección. Vale ${Math.round(vidaMs / 60_000)} minutos.`],
    pie: 'Si no lo pediste tú, ignóralo.',
  }),
  correoCambiado: (para: string, nuevo: string, cuenta: string) => carta(para, 'El correo de tu cuenta de Esme ha cambiado', {
    titulo: 'Tu cuenta usa otro correo', frases: [`Desde ahora, tu cuenta de Esme entra con ${nuevo}. Este correo ya no recibirá códigos.`],
    boton: { texto: 'Revisar mi cuenta', url: cuenta }, pie: 'Si no fuiste tú, escribe al equipo de Esme cuanto antes: alguien tiene tu sesión.',
  }),
  cuentaBorrada: (para: string) => carta(para, 'Tu cuenta de Esme se ha borrado', {
    titulo: 'Tu cuenta se ha borrado', frases: ['Hemos borrado tu cuenta, tus dispositivos y tus passkeys. Lo que vive en tu mente sigue en tu equipo: nunca estuvo aquí.'],
  }),
}
