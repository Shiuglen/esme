# El relevo por contexto, medido (12-nov-2026)

**Qué se midió.** Las mismas 256 sesiones de Claude Code del PC de operador que en [`2026-11-12-gasto-sesiones.md`](2026-11-12-gasto-sesiones.md) (13.731 llamadas, peso total 800 M), con `scripts/gasto_sesiones.py`. Esta vez la pregunta es otra: no «cuánto ahorraría relevar en cualquier momento» (el techo del 36 %), sino **cuánto ahorra la regla que Esme aplica de verdad**, que solo releva cuando la persona vuelve a pedir algo y nunca a mitad de un turno. Para saber dónde acaba un turno el script mira el tipo de los bloques y su hora; el texto no se lee.

**Lo que salió, antes de simular nada.**

- La persona volvió a pedir algo dentro de una sesión **277 veces**. Cada turno hace de media 27 llamadas, y la conversación pesa de mediana 634.000 fichas cuando vuelve.
- En **52** de esas veces la caché ya había caducado, y la llamada de retomar tuvo que volver a escribir la conversación entera. **Esas 52 llamadas solas son el 7,9 % de todo el peso.** Es el gasto más caro por llamada que hay, y ninguna cuenta del 36 % lo veía: aquella solo recortaba lo releído.
- La caché de la suscripción de operador vive **una hora**, no cinco minutos: las 54 pausas de más de una hora la encontraron caducada, y de las 42 de entre 5 y 60 minutos solo 3 releyeron menos de la mitad. Por eso el motor le dice a Esme en cuál de las dos escribe, y la regla no supone nada.

**La regla** (`app/src/main/taller/relevo-contexto.ts`). Entre un turno y el siguiente, Esme abre una conversación nueva con una nota cuando se cumplen dos cosas:

1. **Hay de dónde soltar.** Con la caché viva, la conversación pesa 150.000 fichas o más. Con la caché caducada, al menos tres veces lo que carga una recién abierta (67.500 con la mochila justa).
2. **Sale a cuenta.** El turno siguiente costaría al menos un 30 % menos relevando que siguiendo. La cuenta pone a un lado releer la conversación en cada llamada (o reescribirla, si la caché caducó) y al otro abrir de nuevo la mochila y la nota, más volver a leer el 15 % de lo soltado.

La nota no gasta una llamada: la compone Esme con lo que ya guarda de la tarea (el encargo, lo pedido y lo respondido en cada turno, y los ficheros que el motor leyó o tocó). Lo cambiado sigue en la copia.

**Qué habría ahorrado en esas sesiones.**

| Lo que carga una conversación nueva | Menos peso | Relevos (en frío + por grande) |
|---|---|---|
| 98.633 fichas (el Claude Code de operador, con toda su cuenta) | 32,4 % | 19 + 53 |
| 19.765 fichas (como lo abre Esme: la mochila justa) | 46,9 % | 49 + 67 |

Con 72 relevos se queda a cuatro puntos del techo anterior (36,3 % con 148 relevos, 37,1 % con 380), porque acierta el momento: retoma en frío y corta entre turnos, donde no hay trabajo a medias.

**De qué depende, dicho claro.**

- **De que la nota baste.** La simulación supone que la conversación nueva trabaja igual de bien. Si en vez del 15 % tuviera que volver a leer el 30 % de lo soltado, el ahorro sería del 27,7 % (44,2 % con la mochila justa); con el 50 %, del 20,9 % (34,1 %). Eso solo lo dicen tareas de verdad con su recibo.
- **De que estas sesiones se parezcan a las tareas de Esme.** Son las sesiones de operador con Claude Code a mano, largas y con un modelo de un millón de fichas. La Esme instalada de operador aún no tiene tareas propias con las que medir.
- **De los motores.** Hoy solo Claude Code dice cuánto relee y dónde escribe. Con los demás no hay cifras y Esme no releva: sin dato no se decide.

**Qué se ve en Esme.** En la conversación, una línea donde ocurre («Conversación nueva con una nota: llevabas 3 h sin tocar esta tarea y retomar la anterior era volver a pagar sus 182.340 fichas enteras…») con su interruptor al lado: «No relevar esta tarea», y vuelta atrás. En Uso, la tarea turno a turno (PR #44) enseña la caída de lo releído.

**Cómo repetirlo.** `python3 scripts/gasto_sesiones.py ~/.claude/projects` (añade `--base 19765` para la mochila justa). Pruebas: `tests/test_gasto_sesiones.py` (17) y, de la regla y del Taller, `relevo-contexto.test.ts`, `reanudar.test.ts`, `claude-uso.test.ts` y `taller.test.ts`.
