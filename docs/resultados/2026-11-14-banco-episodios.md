# El banco de las tareas parecidas (14-nov-2026)

**Qué mide:** corriges una tarea a una IA («el icono va en build/icons, no en assets») o la descartas. Semanas después pides algo parecido, con otras palabras y quizá a otra IA o en otro proyecto. Antes de empezar, ¿le llega lo que pasó? Compara la mente de antes con la de los episodios (etapa 2). Sin gastar nada: ni una llamada a un modelo.

**Resultado:** con la mente de antes no llega nunca, porque lo que decidías se quedaba en la app. Con los episodios, a 1.200 fichas llega el 70 % de las veces de media en cinco semillas (50 % en la más difícil), frente al 42 % si cada tarea fuera un recuerdo más. Con las 4.000 fichas de siempre, 82 % frente a 75 %. Para lo que nunca se pidió, el bloque sale de más entre un 0 y un 17 % de las veces.

## Cómo se mide
- **Los datos** son sintéticos y salen de una semilla. Hay 12 familias de encargos («arregla el icono del instalador», «escribe la guía de despliegue»…), cada una con 4 maneras de pedirla y la corrección que le harías. Algunas familias se parecen a propósito (el icono y el login del instalador; la guía de despliegue y la de instalación).
- **Antes** se hacen de 1 a 3 tareas por familia en 6 proyectos y con 4 IAs. Unas te las quedas, otras las corriges y otras las descartas. Alrededor hay **2.000 notas**, 7 de cada 10 sobre lo mismo que las tareas («el icono del instalador de Windows de tienda falló; lo comentamos en la reunión»). Así es una mente de verdad, con conversaciones importadas y notas sobre los mismos temas. Con solo 240 notas variadas cualquier mente encuentra la lección (100 % en ambas), y el banco no distinguía nada.
- **Las preguntas** son 24 encargos nuevos. 12 piden una familia con la forma que no se usó antes; en 4 de ellas la lección es de otro proyecto. Las otras 12 son encargos que nunca se pidieron.
- **Por pregunta** se mira el texto que recibiría la IA con el mismo presupuesto:
  - **Llega:** está lo que corregiste a la tarea parecida.
  - **Dice de dónde:** si fue en otro proyecto, llega diciendo de cuál.
  - **Ajena:** llega la corrección de una tarea de otra familia.
  - **Bloque de más:** sale «[tareas parecidas]» para un encargo que nunca se pidió.
- **Los presupuestos** son los de la app: 2.400 fichas en Rápido, 4.000 lo de siempre y 6.400 en A fondo. Se miden 300, 1.200, 2.400 y 4.000.
- **Se corre con** `uv run python scripts/banco_episodios.py` (codificador de las pruebas) o `--lente real` (la lente de verdad, en un PC que la tenga). `--semilla` y `--ruido` cambian los datos.

## Resultado (semilla 7, la más difícil de las seis)
| Mente | Presupuesto | Llega | Dice de dónde | Ajena | Bloque de más | Fichas (del bloque) |
|---|---|---|---|---|---|---|
| Antes: la mente no sabe cómo acabó nada | 1.200 | **0 %** | 0 % | 0 % | 0 % | 1.194 |
| Cada tarea, un recuerdo más | 300 | **8 %** | 0 % | 50 % | 0 % | 295 |
| Cada tarea, un recuerdo más | 1.200 | **25 %** | 0 % | 54 % | 0 % | 1.196 |
| Cada tarea, un recuerdo más | 4.000 | **58 %** | 25 % | 58 % | 0 % | 3.995 |
| Con su bloque (lo de ahora) | 300 | **8 %** | 0 % | 50 % | 0 % | 294 (2) |
| Con su bloque (lo de ahora) | 1.200 | **50 %** | 25 % | 54 % | 0 % | 1.195 (28) |
| Con su bloque (lo de ahora) | 4.000 | **67 %** | 25 % | 58 % | 0 % | 3.996 (28) |

A 2.400 fichas sale lo mismo que a 1.200. Escribir una tarea cuesta 9 ms con 2.000 recuerdos alrededor.

**Con otras cinco semillas** (1 a 5), cuánto llega:

| Mente | 1.200 fichas | 4.000 fichas |
|---|---|---|
| Cada tarea, un recuerdo más | 42 % (de 25 a 58) | 75 % (de 67 a 92) |
| Con su bloque | **70 %** (de 67 a 83) | **82 %** (de 75 a 92) |

**El umbral del bloque** (cuánto se tiene que parecer lo que pides a lo que pediste). Es la media de las semillas 1 a 5, sin presupuesto que corte:

| Umbral | Llega por el bloque | Ajena | Bloque de más |
|---|---|---|---|
| 0,5 | 77 % | 30 % | 33 % |
| **0,6 (el de ahora)** | **50 %** | **8 %** | **7 %** |

## Qué dice
- **Lo nuevo es que la mente se entere.** Antes, lo que decidías y corregías se quedaba en el libro de la app y ninguna IA lo recibía (0 %).
- **El bloque gana donde más se usa.** Compara lo que pides con lo que pediste, y no con todo el texto de la tarea ni con lo que compite alrededor. A 1.200 y 2.400 fichas llega bastante más que por el recuerdo normal (70 frente a 42 % de media). A 4.000 la ventaja se estrecha, porque con tanto sitio el recuerdo normal también la encuentra.
- **Con 300 fichas no cabe.** El bloque tiene como mucho un quinto del presupuesto (60 fichas) y una línea con su cabecera ocupa más. Ningún nivel de la app pide tan poco, así que se deja así.
- **El coste del recuerdo normal es la tarea ajena.** En la mitad de los encargos llega la corrección de otra familia. Suele ser la vecina: pides el icono del instalador y te llega lo que dijiste del login del instalador, marcado como otra tarea. Probé que los episodios entraran solo por el bloque: lo ajeno baja del 54 al 17 %, pero a 4.000 fichas llega menos (del 67 al 50 %). Lo dejo como está: una tarea también es un recuerdo («¿qué le dije a Codex del icono?») y la línea dice de qué tarea es. Se decide con la lente de verdad.

## Lo que este banco no prueba
- **La lente.** Con el codificador de las pruebas, que es una bolsa de palabras, «corrige el inicio de sesión» y «arregla el login» casi no se parecen. Por eso el bloque solo pilla la mitad a 0,6. La lente de verdad (EmbeddingGemma) entiende sinónimos y cambiará las dos cosas: lo que llega y dónde va el umbral. **Falta correrlo con `--lente real` en el PC de operador.** Desde aquí no se puede: no llega Hugging Face. Hasta entonces el umbral se queda en 0,6, que no saca bloques de más.
- **Las frases** salen de una plantilla y son pocas: 12 lecciones por semilla y solo 4 de otro proyecto. «Dice de dónde» con 4 casos es un indicio, no una medida.
- **Que la IA haga caso.** Aquí se mide que le llegue, no que deje de repetir el error. Eso se mide con tareas de verdad, cuando estén las de la invitación de operador.
