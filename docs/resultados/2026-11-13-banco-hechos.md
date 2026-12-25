# El banco de los hechos que cambian (13-nov-2026)

**Qué mide:** cuando algo deja de ser verdad («aquí el gestor de paquetes es npm», luego yarn, luego pnpm), ¿qué le llega a la IA antes de trabajar? Compara la mente de antes con la de los hechos con tiempo (PR #99). Sin gastar nada: ni una llamada a un modelo.

**Resultado:** con la mente de antes, ningún contexto llega limpio. Con la nueva, llegan limpios todos cuando la IA pone la casilla, y 9 de cada 10 cuando la nombra a su manera y hace caso del aviso.

## Cómo se mide
- **Los datos** son sintéticos y salen de una semilla: 6 proyectos, 8 casillas por proyecto que cambian tres veces (lo que hoy vale en un proyecto es lo que dejó de valer en otro), 3 preferencias tuyas que también cambian y 240 notas de ruido. Las frases dicen «Aquí…», como las escribe el Taller, sin nombrar el proyecto. 391 frases y 54 preguntas.
- **Por pregunta** se mira el texto que recibiría la IA con el mismo presupuesto:
  - **Vigente:** está la frase que vale hoy en ese proyecto.
  - **Contradicción:** hay otra frase de la misma casilla (una vieja, o la de otro proyecto) sin nada que diga que no vale aquí. Una frase que llega marcada como de otro proyecto no cuenta.
  - **Callada:** esa contradicción llega sin ningún aviso de «por aclarar».
  - **Limpio:** vigente y sin contradicción.
  - **Gana la más nueva:** la medida generosa. Si la IA se quedara con la frase de fecha más reciente, ¿acertaría?
- **Se corre con** `uv run python scripts/banco_hechos.py` (codificador de las pruebas) o `--lente real` (la lente de verdad, en un PC que la tenga).

## Resultado (presupuesto de 600 fichas)
| Mente | Vigente | Contradicción | Callada | Limpio | Gana la más nueva | Fichas |
|---|---|---|---|---|---|---|
| La de hoy: cada frase es un recuerdo más | 100 % | 100 % | 100 % | **0 %** | 30 % | 594 |
| Nueva, la IA pone la casilla | 100 % | 0 % | 0 % | **100 %** | 100 % | 593 |
| Nueva, la IA nombra la casilla a su manera | 100 % | 59 % | 19 % | **41 %** | 74 % | 594 |
| Igual, y la IA hace caso del aviso de `remember` | 100 % | 9 % | 9 % | **91 %** | 100 % | 594 |
| Nueva, sin casilla | 100 % | 100 % | 7 % | **0 %** | 35 % | 595 |

Con 300 y con 1.200 fichas el «limpio» es el mismo en las cinco. Con otras tres semillas se mueve poco: 0 %, 100 %, 28 a 33 %, 89 a 93 % y 0 %. Escribir cuesta de 2 a 4 ms por frase en las cinco.

## Qué dice
- **La mente de antes falla siempre en esto,** y no por recordar mal: recuerda las tres versiones porque se parecen. No tiene dónde apuntar cuál vale ni de qué proyecto es. Con la fecha tampoco se arregla (30 %), porque la frase más nueva suele ser de otro proyecto.
- **El contexto cuesta lo mismo.** «Lo que sé hoy» sale del mismo presupuesto.
- **El punto flaco es el nombre de la casilla.** Si la IA dice «package manager» donde otra dijo «gestor de paquetes», son dos casillas. Al medirlo salió un 41 % y se cambió el diseño: lo que casi repite algo que ya vale queda por aclarar, el aviso viaja con la frase, a quien escribe se le dice bajo qué tema está lo otro, y elegir enseña el alias. Con eso, si la IA hace caso, 91 %.
- **Lo que queda (9 %):** dos frases de la misma casilla que no se parecen («Quiero respuestas largas y con detalle» y «Quiero respuestas cortas y al grano») dichas con nombres distintos. Sin leer el sentido no se ve: es trabajo para el sueño.
- **Sin casilla no mejora el «limpio»,** pero casi todo llega avisado (7 % callado frente a 100 %).

## Límites, dichos claros
- **El codificador es el de las pruebas** (bolsa de palabras). Mide el mecanismo, no la lente. Falta correrlo en local con la lente real y calibrar ahí los dos umbrales (0,82 para chocar, 0,86 para dar dos nombres por el mismo; medido después en [`2026-11-14-umbrales-hechos.md`](2026-11-14-umbrales-hechos.md)).
- **Las frases son de plantilla.** Dos versiones se parecen mucho, y eso favorece que el aviso salte. Con frases libres saltará menos.
- **«Hace caso del aviso» es el techo:** una IA que siempre obedece. No está medido con modelos de verdad cuántas veces repiten el nombre de la casilla o hacen caso.
- **No mide si la respuesta final es mejor,** solo lo que le llega a la IA. Eso lo dirá el banco de tareas (`2026-11-13-banco.md`) cuando corra con la mente nueva.
