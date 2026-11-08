// El único sitio de la app donde se pegan las claves de los proveedores. Sin dependencias: lo leen el proceso principal y la
// ventana, para que todos los mensajes que piden una clave manden al mismo sitio y con el mismo nombre.
export const DONDE_CLAVES = 'Ajustes › Motores › Tus claves'

/** Lo que se dice cuando Esme no tiene ningún modelo con el que trabajar. */
export const SIN_MOTOR = `pega una clave en ${DONDE_CLAVES} (con una de OpenRouter hay modelos gratis) o instala un agente en la Tienda`
