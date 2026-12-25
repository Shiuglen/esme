# La regla del taller de noche: cuánto se equivoca (13-nov-2026)

**Qué es:** la medida de la regla con que Esme decide, de noche, si se queda un cambio en sí misma (`app/src/main/taller-nocturno/`, el cuarto paso de «Esme se mejora sola»). Sin gastar nada: las corridas son simuladas; la noche es la de verdad (`unaNoche`, con su criba, sus tramos, su juicio y su vara).

**Resultado:** la primera regla que se escribió («sumar y comparar») se quedaba **una de cada seis** variantes que no cambian nada. La de ahora se queda **una de cada 300 a 400**, casi nunca una que cuesta más o aprueba menos, y decide con 10 a 20 corridas de la retadora en vez de 30. A cambio ve poco: una variante que de verdad cuesta un 25 % menos se queda una de cada diez veces, y una que aprueba más tareas sin costar menos, casi nunca. Con 30 tareas y una corrida por tarea no hay regla honrada que vea más.

## Por qué falló la primera
La primera regla sumaba lo de cada grupo y comparaba el coste por tarea aprobada: se queda la retadora si aprueba más sin costar más, o lo mismo con un 15 % menos. Parece sensato y no lo es, por dos motivos.
- **Una IA da distinto cada vez.** La misma tarea, con la misma configuración, sale aprobada una noche y suspendida la siguiente, y cuesta el doble o la mitad. Con diez tareas apartadas, una variante que no cambia nada «aprueba una más» por pura suerte muchas veces.
- **Dividir por las aprobadas cuenta la suerte dos veces.** Si la retadora aprueba una más por suerte, su coste por aprobada baja solo por eso, y «aprueba más sin costar más» se cumple sin que haya cambiado nada.

## La de ahora
Compara tarea a tarea (la misma tarea con la misma IA, la que manda frente a la retadora) con dos pruebas exactas que no suponen nada de cómo se reparte el gasto (`estadistica.ts`):
- **¿Gasta menos?** Wilcoxon de rangos con signo, a una cola, sobre el cociente de gasto de cada tarea. Una corrida disparatada no decide sola: cuenta el orden de los tamaños, no cuánto.
- **¿Aprueba más?** La prueba del signo (McNemar) sobre las tareas en que una aprobó y la otra no.

Y lo hace por tramos, en el orden que menos corridas gasta (`noche.ts`):
1. **La vara.** Antes de retar, la que manda tiene que aprobar alguna tarea con la IA de esa noche. Si en 12 no aprueba ninguna, no se juzga nada y se dice: con una IA así toda variante saldría «no aprueba ninguna» por culpa de la IA.
2. **La criba** (6 tareas vistas, indulgente): fuera la que aprueba claramente menos o ni ahorra ni aprueba más.
3. **Las apartadas** (10 tareas que la variante nunca vio, exigente, 5 % de error): tiene que aprobar al menos las mismas y, o bien aprobar más de forma que no pueda ser suerte, o bien ahorrar un 15 % de forma que no pueda ser suerte.
4. **El resto de vistas** (14 tareas, 20 % de error): lo mismo. Solo entonces se promueve.

## Lo medido
20.000 noches por casilla (`app/scripts/simular-noche.ts`; 30 s). Un banco con la misma partición del repositorio: 20 tareas vistas y 10 apartadas. Cada tarea tiene su dificultad (la probabilidad de que la IA la apruebe, de una Beta) y su tamaño (lognormal); cada corrida, su suerte: aprueba o no a cara o cruz, y cuesta el tamaño por un ruido lognormal de 0,4 o de 0,7 (con 0,4, la misma tarea sale sin esfuerzo un 50 % más cara o un tercio más barata de una vez a otra; con 0,7, el doble o la mitad).

### IA floja (aprueba 1 de cada 4), ruido 0,4

| La retadora, de verdad | Sumar y comparar la promueve | El taller la promueve | La descarta | Sin vara | Corridas de la retadora |
|---|---|---|---|---|---|
| no cambia nada | 16,6 % | 0,26 % | 96,5 % | 3,26 % | 12,0 de 30 |
| cuesta un 25 % más | 9,89 % | 0,01 % | 96,8 % | 3,16 % | 9,9 de 30 |
| aprueba un 20 % menos | 6,97 % | 0,06 % | 96,8 % | 3,13 % | 11,1 de 30 |
| aprueba un 20 % menos y cuesta un 25 % menos | 15,5 % | 5,14 % | 91,6 % | 3,23 % | 15,1 de 30 |
| cuesta un 10 % menos | 21,5 % | 1,50 % | 95,1 % | 3,40 % | 13,3 de 30 |
| cuesta un 25 % menos | 30,4 % | 9,96 % | 86,7 % | 3,38 % | 16,4 de 30 |
| cuesta un 40 % menos | 35,6 % | 26,1 % | 70,8 % | 3,02 % | 20,3 de 30 |
| aprueba 20 puntos más | 74,2 % | 2,11 % | 94,6 % | 3,27 % | 14,6 de 30 |

### IA media (aprueba 4 de cada 9), ruido 0,4

| La retadora, de verdad | Sumar y comparar la promueve | El taller la promueve | La descarta | Sin vara | Corridas de la retadora |
|---|---|---|---|---|---|
| no cambia nada | 16,1 % | 0,23 % | 99,7 % | 0,08 % | 12,3 de 30 |
| cuesta un 25 % más | 6,30 % | 0,00 % | 99,9 % | 0,09 % | 10,5 de 30 |
| aprueba un 20 % menos | 4,24 % | 0,07 % | 99,8 % | 0,14 % | 11,0 de 30 |
| aprueba un 20 % menos y cuesta un 25 % menos | 9,62 % | 3,21 % | 96,7 % | 0,12 % | 14,4 de 30 |
| cuesta un 10 % menos | 20,9 % | 1,48 % | 98,4 % | 0,11 % | 13,6 de 30 |
| cuesta un 25 % menos | 30,3 % | 10,3 % | 89,7 % | 0,04 % | 16,8 de 30 |
| cuesta un 40 % menos | 35,7 % | 27,3 % | 72,6 % | 0,10 % | 20,7 de 30 |
| aprueba 20 puntos más | 65,3 % | 1,76 % | 98,2 % | 0,08 % | 14,9 de 30 |

### IA media, ruido 0,7

| La retadora, de verdad | Sumar y comparar la promueve | El taller la promueve | La descarta | Sin vara | Corridas de la retadora |
|---|---|---|---|---|---|
| no cambia nada | 15,3 % | 0,33 % | 99,6 % | 0,12 % | 12,3 de 30 |
| cuesta un 25 % más | 7,05 % | 0,01 % | 99,9 % | 0,07 % | 11,2 de 30 |
| aprueba un 20 % menos | 4,17 % | 0,07 % | 99,8 % | 0,12 % | 11,0 de 30 |
| aprueba un 20 % menos y cuesta un 25 % menos | 8,18 % | 1,17 % | 98,7 % | 0,09 % | 12,8 de 30 |
| cuesta un 10 % menos | 19,1 % | 0,80 % | 99,1 % | 0,11 % | 13,0 de 30 |
| cuesta un 25 % menos | 26,0 % | 3,67 % | 96,3 % | 0,07 % | 14,5 de 30 |
| cuesta un 40 % menos | 31,9 % | 11,2 % | 88,7 % | 0,08 % | 16,8 de 30 |
| aprueba 20 puntos más | 56,6 % | 2,02 % | 97,9 % | 0,09 % | 14,9 de 30 |

## Cómo leerlo
- **No se engaña.** De lo que no mejora nada, o empeora, se queda menos de un 0,4 %. «Sumar y comparar» se quedaba de un 4 % a un 17 %: en un mes de noches, Esme habría cambiado varias veces por nada, y cada cambio por nada es una configuración que la persona ya no reconoce.
- **El caso dudoso.** Aprobar un 20 % menos costando un 25 % menos sale casi igual en coste por tarea aprobada, y aun así es peor para quien espera el trabajo. Se queda de un 1 % a un 5 % de las veces. Es el error que queda, y por eso el cambio siempre se dice y se deshace con un gesto.
- **Ve poco.** De diez variantes que de verdad cuestan un 25 % menos, se queda una; de las que cuestan un 40 % menos, una de cada cuatro (con mucho ruido, una de cada nueve). La mayoría se pierde porque, con diez tareas, la retadora aprueba una menos que la otra por suerte cuatro de cada diez veces, y la regla no deja pasar «aprueba menos».
- **No ve la calidad sola.** Una variante que aprueba 20 puntos más sin costar menos se queda un 2 % de las veces: en diez tareas apartadas, esa mejora son dos aprobadas más, y eso no se distingue de la suerte. «Sumar y comparar» la promovía tres de cada cuatro veces, pero con la misma mano con que promovía lo que no cambiaba nada.
- **Gasta menos en decidir.** La retadora corre de 10 a 20 tareas de media, no 30: la mayoría cae en la criba o en las apartadas.

## Lo que esto dice de las noches
- Con el tope de un proveedor gratis (unas 50 peticiones al día, y una tarea se lleva de 15 a 40), una noche da para una a tres corridas. Juzgar una variante son de 20 a 40 corridas entre las dos: **semanas por variante**. Con una IA local, o con un tope generoso, son noches.
- Con genes numéricos (cuánto lee de cada fichero, cuántos pasos da) lo normal es que casi ninguna vecina mejore un 25 %. El taller, tal como está, va a decir casi siempre «probé esto y no me lo quedo». Eso es lo correcto con lo que puede medir, y hay que contarlo así.

## Lo siguiente, por orden de lo que más daría
1. **El canario:** probar la candidata en una parte de las tareas reales de la persona, las que acaban con recibo. No cuesta nada de más, usa sus IAs de verdad y da decenas de medidas por semana en vez de una a tres por noche.
2. **La nota y no solo el aprobado:** cada corrida ya guarda qué parte de las pruebas pasó (`nota`). Con ella, «aprueba más» deja de ser cara o cruz por tarea. Hay que medirlo con este mismo simulador antes de tocar la regla.
3. **Proponer con cabeza:** que una IA lea dónde falla Esme y proponga otro texto de su oficio (`propio.oficio`), en vez de mover un número un paso. Ahí pueden estar las mejoras grandes; entonces las tareas apartadas importan de verdad.
4. **Repetir corridas** de las tareas que más dudan, cuando haya con qué.

## Cómo repetirlo
```
cd app
npx esbuild scripts/simular-noche.ts --bundle --platform=node --format=esm --outfile=/tmp/simular-noche.mjs
node /tmp/simular-noche.mjs 20000
```
La semilla es fija: da estas mismas tablas.
