// El único sitio de la app donde se pegan las claves de los proveedores. Sin dependencias: lo leen el proceso principal y la
// ventana, para que todos los mensajes que piden una clave manden al mismo sitio y con el mismo nombre.
export const DONDE_CLAVES = 'Ajustes › Proveedores › Tus claves'

/** Lo que se dice cuando Esme no tiene con qué trabajar. Se ofrecen suscripciones y claves, nunca CLIs (operador, 9-nov). */
export const SIN_MOTOR = `conecta tu suscripción de Claude o pega la clave de un proveedor en ${DONDE_CLAVES} (con una de OpenRouter hay modelos gratis)`

/** Lo que se dice cuando se encarga algo y Esme no tiene con qué trabajar (la conversación, Oficio, los proyectos). */
export const SIN_MOTOR_TALLER = `Esme aún no tiene con qué trabajar: ${SIN_MOTOR}.`

/** Cuando Esme busca SOLA otro motor (el relevo, el consejo) y no hay ninguno: puede que tengas motores, pero agotados, sin
 *  cuenta o de los que solo trabajan si los eliges tú (el adaptador de Claude: su uso con tu suscripción lo decides tú). */
export const SIN_OTRO_MOTOR = `pega una clave en ${DONDE_CLAVES} (Esme trabaja con ella) o entra en otro agente. Los que solo trabajan si los eliges tú, como Claude, no se eligen solos`
