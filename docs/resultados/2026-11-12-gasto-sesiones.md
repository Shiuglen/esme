# El gasto de las sesiones, medido (12-nov-2026)

**Qué se midió.** Las 256 sesiones de Claude Code que hay en el PC de operador (28-sep a 10-nov; 13.731 llamadas al modelo), con `scripts/gasto_sesiones.py`. El script lee solo las cifras de uso de cada respuesta, nunca el texto, y no enseña nombres. El «peso» pone todo en fichas de entrada nuevas: releer de la caché vale 0,1, escribir en la caché 1,25 (5 min) o 2 (1 h) y la respuesta 5.

**Lo que salió.**

| Adónde se va | Fichas | Parte del peso |
|---|---|---|
| Releer la conversación (caché) | 5.481 M | 68,5 % |
| Escribir en la caché de 1 h | 58 M | 14,6 % |
| La respuesta del modelo | 17 M | 10,5 % |
| Escribir en la caché de 5 min | 41 M | 6,4 % |

- Peso total: 800 M. De él, el 23,8 % es de subagentes (5.708 llamadas).
- Cada llamada carga de mediana 553.949 fichas; el 95,3 % carga más de 200.000.
- Una sesión recién abierta ya carga 98.633 fichas (instrucciones, herramientas, plugins y `CLAUDE.md`). Releer solo eso en cada llamada es el 9,8 % del peso. En ese PC hay 1.008 skills de plugins, 122 agentes y 11 servidores MCP, y la copia local del repo aún carga el `ESME.md` de 234 KB.
- Al reanudar, Claude Code copia la conversación al fichero nuevo: se quitaron 4.208 respuestas repetidas para no contarlas dos veces.

**Qué ahorraría un relevo** (escribir una nota de 2.000 fichas y seguir en una sesión nueva con la base y la nota):

| Se releva al pasar de | Menos peso | Relevos |
|---|---|---|
| 150.000 fichas releídas | 37,1 % | 380 |
| 250.000 | 36,3 % | 148 |

Es un **techo**: da por hecho que la sesión nueva trabaja igual de bien con la nota. Eso se mide con tareas de verdad y su recibo, no con este script.

**Qué se saca de aquí.**
1. Lo caro no es que el modelo piense (10,5 %): es arrastrar la conversación (68,5 %). Más agentes y sesiones más largas lo empeoran.
2. Hay dos palancas que un harness puede mover y un modelo no: el **relevo** (hasta un 36 %) y la **mochila** (lo que se carga al abrir: casi un 10 % solo en la cadena principal, más cada subagente).
3. El Taller ya abre cada tarea en su sesión y la mente le pasa solo lo que toca. Falta medirlo dentro de Esme con el mismo peso y enseñarlo por tarea.

**Cómo repetirlo.** `python3 scripts/gasto_sesiones.py ~/.claude/projects --umbral 150000 --umbral 250000`. Pruebas: `tests/test_gasto_sesiones.py` (11, con cifras hechas a mano; 11 mutantes caídos).
