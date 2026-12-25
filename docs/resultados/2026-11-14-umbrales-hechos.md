# Los umbrales de los hechos, con la lente real y con notas de verdad (14-nov-2026)

**Qué se quería saber:** los hechos deciden dos cosas por parecido, sin llamar a ningún modelo: si dos nombres son la misma casilla (`sim_tema`, 0,86) y si un hecho nuevo puede contradecir a otro que ya vale (`sim_choque`, 0,82). Los dos umbrales se pusieron con el codificador de las pruebas. ¿Sirven con la lente de verdad (EmbeddingGemma)? ¿Hay otros mejores?

**Resultado:** no hay ningún umbral bueno. Con las frases del banco parecía que sí: comparando con la instrucción de parecido entre frases de la lente, el aviso de choque pasaba de cazar el 56 % de las contradicciones al 98 %, sin un solo aviso de sobra. Medido con las notas de una mente de verdad, ese mismo cambio habría puesto un aviso de sobra en el 96 % de las notas. El parecido dice si dos frases hablan de lo mismo, no si se contradicen. **No se cambia ningún umbral de serie.** Hace falta otra señal, y es el paso siguiente.

## 1. Lo que dice el banco
`scripts/calibra_hechos.py --lente real --prefijos` compara, con los nombres y las frases del banco de los hechos, los pares que deberían juntarse («buenos») con los que no («malos»): 33 y 279 para la misma casilla, 85 y 716 para el choque. Entre paréntesis, qué parte de los buenos y de los malos queda junta con ese umbral.

| Mente | Decisión | Parecido buenos (mín · mediana · máx) | Parecido malos (mín · mediana · máx) | Con el umbral de hoy | Sin falsos | Separa | Con margen (+0,02) | Fuera de muestra |
|---|---|---|---|---|---|---|---|---|
| nueva (`init`) | Misma casilla | 0,402 · 0,718 · 0,949 | 0,244 · 0,456 · 0,781 | 0,86 (27 % · 0 %) | 0,781 (30 % · 0 %) | 0,892 | 0,801 (30 % · 0 %) | 33 % · 1,1 % |
| nueva (`init`) | Choque | 0,687 · 0,838 · 0,958 | 0,379 · 0,531 · 0,760 | 0,82 (56 % · 0 %) | 0,760 (89 % · 0 %) | 1,000 | 0,780 (81 % · 0 %) | 81 % · 0,3 % |
| de la app de antes (`app`) | Misma casilla | 0,367 · 0,671 · 0,874 | 0,223 · 0,406 · 0,696 | 0,86 (3 % · 0 %) | 0,696 (39 % · 0 %) | 0,876 | 0,716 (36 % · 0 %) | 36 % · 0,4 % |
| de la app de antes (`app`) | Choque | 0,593 · 0,762 · 0,916 | 0,234 · 0,394 · 0,672 | 0,82 (16 % · 0 %) | 0,672 (92 % · 0 %) | 1,000 | 0,692 (84 % · 0 %) | 84 % · 0,3 % |

- **Separa:** de un par bueno y uno malo al azar, cuántas veces el bueno se parece más (1,00 = se separan del todo).
- **Fuera de muestra:** el umbral se pone sin mirar una casilla y se prueba en ella; así con todas.
- La mente nueva guarda los recuerdos con el prefijo de documento de la lente; la de la app de antes, sin prefijo. Por eso el mismo umbral no significa lo mismo en las dos.

Con cada instrucción de la lente delante del texto (EmbeddingGemma codifica distinto según para qué es el texto):

| Instrucción | Misma casilla: separa | sin falsos | fuera de muestra | Choque: separa | sin falsos | fuera de muestra |
|---|---|---|---|---|---|---|
| como los recuerdos (documento) | 0,892 | 0,781 (30 %) | 33 % · 1,1 % | 1,000 | 0,760 (89 %) | 81 % · 0,3 % |
| ninguna | 0,876 | 0,696 (39 %) | 36 % · 0,4 % | 1,000 | 0,672 (92 %) | 84 % · 0,3 % |
| **parecido entre frases** | **0,948** | 0,762 (58 %) | 52 % · 0,4 % | 1,000 | 0,655 (99 %) | **98 % · 0,0 %** |
| comprobar un hecho | 0,939 | 0,710 (42 %) | 42 % · 1,1 % | 1,000 | 0,633 (96 %) | 93 % · 0,0 % |
| clasificar | 0,839 | 0,779 (39 %) | 33 % · 0,0 % | 0,997 | 0,749 (85 %) | 79 % · 0,6 % |
| agrupar | 0,748 | 0,941 (24 %) | 21 % · 0,0 % | 0,990 | 0,934 (53 %) | 31 % · 0,3 % |

Leído solo, esto dice: compara con la instrucción de parecido y baja el choque a 0,68. Se implementó así (rama `claude/mente-umbrales-reales`, commit `da930b3`) y antes de fusionarlo se midió lo que el banco no ve.

**La pista de que algo fallaba estaba en la tabla:** el choque «separa» 1,000 con casi cualquier instrucción. Los pares malos del banco son casillas distintas de un proyecto de mentira («el puerto local» contra «el gestor de paquetes»): demasiado fáciles.

## 2. Lo que dice una mente de verdad
`scripts/avisos_reales.py` abre una mente solo para leer y, de las notas de una clase de procedencia, mide el parecido de cada una con la más parecida de las demás. Es lo que `hechos.py` mira al apuntar un hecho nuevo. Casi ninguna nota contradice a otra, así que la parte que pasa de un umbral es, con poco error, la de avisos que sobrarían. No enseña ni guarda ningún texto: solo parecidos.

Se midió en una mente real de referencia (7.629 recuerdos, lente real), con las notas escritas por el usuario (188), las de agentes (28) y una muestra de lo importado (300 de 1.419).

**El vecino más parecido de cada nota** (mediana · p90 · p99):

| Cómo se compara | Tú (188) | Tu equipo (28) | Importado (300) |
|---|---|---|---|
| como los recuerdos | 0,758 · 0,872 · 0,929 | 0,821 · 0,966 · 0,968 | 0,837 · 0,921 · 0,965 |
| parecido entre frases | 0,836 · 0,906 · 0,950 | 0,901 · 0,940 · 0,967 | 0,904 · 0,949 · 0,965 |
| comprobar un hecho | 0,773 · 0,887 · 0,944 | 0,794 · 0,874 · 0,961 | 0,849 · 0,933 · 0,965 |

La mitad de las notas reales tiene una vecina a 0,76 o más. En el banco, el par malo más parecido de todos estaba a 0,760.

**Por umbral, con las 188 notas reales del usuario:** avisos de sobra · contradicciones del banco cazadas.

| Umbral | como los recuerdos | parecido entre frases | comprobar un hecho |
|---|---|---|---|
| 0,68 | 73 % · 100 % | **96 % · 93 %** | 79 % · 85 % |
| 0,76 | 49 % · 91 % | 82 % · 40 % | 54 % · 59 % |
| 0,82 (hoy) | **24 % · 56 %** | 56 % · 12 % | 33 % · 33 % |
| 0,86 | 15 % · 34 % | 32 % · 2 % | 14 % · 21 % |
| 0,90 | 6 % · 19 % | 14 % · 1 % | 9 % · 11 % |
| 0,94 | 0 % · 2 % | 2 % · 0 % | 2 % · 1 % |

**Al revés: si se tolera que sobre un aviso en 1 de cada 10 notas, ¿cuántas contradicciones se cazan?**

| Cómo se compara | Tú | Tu equipo | Importado |
|---|---|---|---|
| como los recuerdos | 29 % (umbral 0,872) | 0 % (0,967) | 7 % (0,921) |
| parecido entre frases | 1 % (0,906) | 0 % (0,947) | 0 % (0,949) |
| comprobar un hecho | 12 % (0,890) | 18 % (0,875) | 1 % (0,933) |

Lo que sale:

- **La instrucción que mejor separaba en el banco es la peor con notas de verdad.** Sube el parecido de todo (la mediana pasa de 0,76 a 0,84) y deja a las contradicciones sin sitio.
- **Ninguna forma de comparar da un punto de trabajo bueno.** La mejor es la de hoy, y aun así: para cazar la mitad de las contradicciones sobra un aviso en una de cada cuatro o cinco notas.
- **El umbral de hoy (0,82) queda sobre esa misma curva.** Moverlo cambia unos avisos de sobra por contradicciones sin cazar; no mejora nada.
- **Un aviso acertaría una vez de cada siete a nueve.** Es una cuenta con un supuesto: si 1 de cada 20 hechos nuevos contradice de verdad a otro sin compartir casilla, con 0,82 saltan 2,8 avisos buenos y 22,8 de sobra por cada 100 hechos; con 0,90, 1 y 5,7.

### Hasta dónde vale esta medida
- **Es una cota alta de los avisos de sobra.** Compara todas las notas entre sí, y la mente solo compara hechos del mismo ámbito. Y son notas, no hechos: una mente con hechos de verdad puede dar otro fondo. La mente de prueba es anterior a la tabla de hechos y no tiene ninguno.
- **Las contradicciones son las del banco,** que cambian una palabra en la misma frase. Las de verdad se dicen con otras palabras y se parecerán menos: se cazarían menos de lo que dice la tabla.
- **Es una persona.** Las tres clases de notas dicen lo mismo, pero es una mente.
- **Crece con la mente.** Cada hecho nuevo se compara con todos los que valen en su ámbito y basta que uno se parezca. Cuantos más haya, más probable es un vecino cercano. Una calibración par a par no lo ve.
- La fila «como los recuerdos» compara vectores que hizo Ollama (las notas) con vectores de ONNX (las frases del banco). El ensayo de abajo midió que es el mismo espacio.

## 3. El ensayo: el cerebro de hoy abre una mente de antes
`scripts/ensayo_mente.py` copia una mente a un sitio temporal, abre la copia con el cerebro de este código y comprueba que no se pierde nada. La original solo se lee, con su huella sha256 antes y después. En una mente real de prueba (`mente_v2`, creada con vectores de EmbeddingGemma vía Ollama):

- 7.050 recuerdos vivos, 579 en la historia y 13 olvidados, antes y después. Un vector por recuerdo.
- 40 recuerdos vueltos a codificar con la lente de hoy (ONNX) frente a los vectores guardados: mediana 1,000, el 5 % más bajo 0,982, mínimo 0,969. **No hay que recodificar nada.**
- Buscando con el principio de 20 recuerdos, sale el suyo el primero en 17 y entre los cinco primeros en 19.
- Abre en 1,6 s y añade las tablas de los hechos y de los episodios. Apunta un hecho de prueba, lo sustituye y, al olvidar los dos, no queda rastro.
- La original, idéntica byte a byte. Los 9 pasos, sí.
- Un dato para mirar: un contexto de 720 fichas se llenó con 4 recuerdos. En esa mente hay trozos largos.

## 4. Lo que cambia en el código
- **Ningún umbral.** Lo de comparar con otra instrucción se retiró de la rama.
- **Olvidar se lleva el nombre de la casilla.** El nombre también es de la persona («mi tratamiento»). Antes, al olvidar el único hecho de una casilla quedaban su nombre, su vector y los alias que apuntaban a ella. Ahora se van cuando ya no lo usa ningún hecho, ni siquiera de la historia.
- **Las medidas quedan:** `calibra_hechos.py` valida fuera de muestra y compara instrucciones (y avisa de lo que no ve); `avisos_reales.py` mide el fondo de una mente real; `ensayo_mente.py` ensaya una mente antes de instalar un cerebro nuevo; `banco_hechos.py` dice con qué umbrales decidió y admite la mente cuyo nombre lleva coma.
- **La regla que sale de aquí:** antes de mover un umbral de la mente, se mide con `avisos_reales.py` en una mente de verdad.

## 5. Lo que sigue
El parecido sirve para encontrar candidatos, no para decidir. Graphiti y mem0 deciden con una llamada a un modelo por cada hecho. Esme no paga esa llamada, pero casi siempre hay un modelo delante: la IA que está escribiendo el hecho. El diseño a medir:

1. **Quien escribe decide, con las casillas a la vista.** Al apuntar un hecho, la mente devuelve las casillas y los hechos más parecidos de ese ámbito (candidatos por parecido, con un umbral bajo que caza casi todo). La IA dice si sustituye a alguno. Ya pasa a medias: la respuesta «por aclarar» trae con quién choca.
2. **El aviso a la persona, solo con una señal fuerte:** que lo diga quien escribe, o que dos casillas se llamen casi igual. Lo demás, una pista al escribir y no una pregunta en Inicio.
3. **Para lo que escribes tú a mano** no hay modelo delante: la pista se enseña al escribir, como «La última vez le dijiste…».
4. Si eso no basta, un modelo pequeño en local solo para los candidatos.

Se medirá con un banco que tenga el fondo de una mente real y contradicciones dichas con otras palabras (las preguntas de «knowledge update» de LongMemEval son un buen punto de partida).
