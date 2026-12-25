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
  // nodemailer lee la URL aquí mismo, y por dos caminos la puede enseñar entera, con la contraseña. Si el lector de
  // URLs no la entiende, prueba con el antiguo de Node, que avisa por stderr con la URL dentro: por eso no le llega
  // ninguna que no se lea. Y si no le gusta algo (un servidor como «h%40x»), lanza un TypeError con la URL en sus
  // propiedades, que Node imprime: se cambia por un error sin nada de ella, y sin `cause`, que también se imprimiría.
  // leerConfig ya rechaza casi todas; esto cubre lo que nodemailer rechace y ella no.
  let t: ReturnType<typeof nodemailer.createTransport> | null = null
  try {
    if (URL.canParse(url)) t = nodemailer.createTransport({ url, ...ESPERAS_SMTP })
  } catch { /* abajo */ }
  if (!t) {
    throw new Error('nodemailer no puede leer FARO_SMTP_URL. El usuario y la contraseña van cifrados para una URL '
      + '(%40 en lugar de @, %23 en lugar de #…); desplegar/poner-correo.sh la escribe así sola.')
  }
  const transporte = t
  return { async enviar(c) { await transporte.sendMail({ from: remitente, to: c.para, subject: c.asunto, text: c.texto, html: c.html }) } }
}

/** El servidor de una FARO_SMTP_URL (host y puerto), sin el usuario ni la contraseña que lleva. */
export function servidorDe(url: string): string {
  try { return new URL(url).host || 'el servidor de correo' } catch { return 'el servidor de correo' }
}

/** Un texto (un error del correo) sin nada de la FARO_SMTP_URL que no deba salir: la dirección entera y la contraseña,
 *  tal cual y descifrada. nodemailer no las pone en el mensaje de sus errores, pero un error de otra capa podría.
 *  La contraseña se busca de dos maneras, porque con un carácter sin cifrar la URL no dice dónde está: la que ve el
 *  lector de URLs y lo que hay entre el primer «:» de las credenciales y la última «@». Lo de menos de 3 caracteres
 *  no se quita: borraría letras sueltas de todo el mensaje y no lo haría más seguro. */
export function sinSecretos(texto: string, url: string): string {
  let vista: string | undefined
  try { vista = new URL(url).password } catch { /* se busca abajo, en el texto de la URL */ }
  const credenciales = /^[a-z][a-z0-9+.-]*:\/\/(.*)@/is.exec(url)?.[1]
  const dosPuntos = credenciales?.indexOf(':') ?? -1
  const escrita = credenciales && dosPuntos >= 0 ? credenciales.slice(dosPuntos + 1) : undefined
  const descifrada = (x: string) => { try { return decodeURIComponent(x) } catch { return x } }
  // La URL entera va primero: quitar antes la contraseña la dejaría partida y el resto no se encontraría.
  const fuera = [url, vista, escrita, vista && descifrada(vista), escrita && descifrada(escrita)]
    .filter((x): x is string => !!x && x.length >= 3)
  return fuera.reduce((r, x) => r.split(x).join('…'), texto)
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
  prueba: (para: string, faro: string) => carta(para, 'El correo de tu Faro funciona', {
    titulo: 'El correo de tu Faro ya funciona',
    frases: [`Este correo lo ha mandado el Faro de ${faro}. Desde ahora, los códigos para entrar en Esme llegan así.`],
    pie: 'No tienes que hacer nada.',
  }),
  codigo: (para: string, codigo: string, enlace: string) => carta(para, `Tu código de Esme: ${codigo}`, {
    titulo: 'Tu código para entrar en Esme', destacado: codigo,
    frases: ['Escríbelo donde te lo pidieron, o entra directamente con el botón. Vale 10 minutos y una sola vez.'],
    boton: { texto: 'Entrar en Esme', url: enlace },
    pie: 'Si no lo pediste tú, no hagas nada: sin el código nadie puede entrar.',
  }),
  dispositivoNuevo: (para: string, donde: string, cuando: string, ip: string | null, cuenta: string) => carta(para, 'Nuevo inicio de sesión en tu cuenta de Esme', {
    titulo: 'Alguien ha entrado en tu cuenta', frases: [`Desde ${donde}, el ${cuando}${ip ? ` (IP ${ip})` : ''}.`, 'Si fuiste tú, no tienes que hacer nada.'],
    boton: { texto: 'Revisar mis dispositivos', url: cuenta },
    pie: 'Si no fuiste tú, cierra esa sesión desde tu cuenta.',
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
  versionFrenada: (para: string, version: string, canal: string, conFallos: number, activas: number, panel: string) => carta(para, `El Faro ha detenido la ${version} de Esme`, {
    titulo: `La ${version} ha dejado de salir`,
    frases: [
      `En las últimas 48 horas, ${conFallos} de ${activas} instalaciones con la ${version} (${canal}) han tenido fallos graves: Esme se cerró, no llegó a arrancar o su mente se cayó.`,
      'Por eso el Faro ha detenido su tirada: nadie más la recibe. Quien ya la tiene, la conserva.',
    ],
    boton: { texto: 'Ver los fallos', url: panel },
    pie: 'Cuando esté arreglada, publica la siguiente. Si crees que es una falsa alarma, reanúdala desde Versiones.',
  }),
  cuentaBorrada: (para: string) => carta(para, 'Tu cuenta de Esme se ha borrado', {
    titulo: 'Tu cuenta se ha borrado', frases: ['Hemos borrado tu cuenta, tus dispositivos y tus passkeys. Lo que vive en tu mente sigue en tu equipo: nunca estuvo aquí.'],
  }),
}
