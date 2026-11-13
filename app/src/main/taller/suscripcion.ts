// Los motores que trabajan con la suscripción de la persona (Pro o Max de Claude, con su sesión, en el Claude Code
// oficial). Ya está pagada y su coste de más es cero: lo que se encarga sin elegir motor va primero ahí (decidido el
// 8-nov). Si se agota su cuota o falla más de lo que acierta, manda lo de siempre: el relevo y lo aprendido.
export const SUSCRIPCION: ReadonlySet<string> = new Set(['claude-code'])
