# Las herramientas justas de cada tarea, medidas (12-nov-2026)

**Qué se midió.** En el PC de operador, con `scripts/mochila_sesiones.py` y en tres pasadas: cuántas fichas lleva la primera llamada de una sesión de Claude Code (2.1.319, su cuenta, una carpeta vacía, las órdenes del Taller y la pregunta «Responde solo con la palabra: ok») según qué herramientas se le dejan, y cuánto añade cada una. Solo nombres y cifras, nunca el texto. Sigue a [`2026-11-12-mochila.md`](2026-11-12-mochila.md).

**Lo que pesa, abierto como lo abre una persona desde su escritorio.**

| Cómo se abre Claude Code | Fichas de la primera llamada | Frente a la justa de antes |
|---|---|---|
| Entera | 63.620 | |
| Sin los conectores de la cuenta | 54.496 | |
| Además sin skills | 43.382 | |
| La justa de antes: además sin `Agent` ni `Workflow` (PR #45) | 19.764 | |
| Quitando solo lo que el Taller no puede atender (14 nombres) | 16.407 | −17,0 % |
| **La justa de ahora: solo las herramientas de trabajo** (`--tools`) | **15.203** | **−23,1 %** |
| Una pregunta, sin herramientas (`--tools ""`) | 11.132 | −43,7 % |

**Lo que pesa, abierto desde dentro de otra sesión de Claude.** El binario hereda las variables `CLAUDE…` de esa sesión y anuncia además herramientas de claude.ai (publicar artefactos, sincronizar diseños, mandar a un proyecto).

| Cómo se abre Claude Code | Fichas de la primera llamada | Frente a la justa de antes |
|---|---|---|
| La justa de antes | 36.381 | |
| Quitando solo lo que el Taller no puede atender | 33.022 | −9,2 % |
| La justa de ahora | 15.445 | −57,5 % |
| Una pregunta, sin herramientas | 11.381 | −68,7 % |

- Es la misma versión del binario y la misma cuenta: la justa de antes pesaba 19.764 o 36.381 según desde dónde se abría. Quitar por nombre lo que sobra no aguanta, porque lo que sobra no depende de Esme. Enumerar lo que entra da 15.203 y 15.445.
- La cifra de la madrugada (19.765) se repitió al limpiar el entorno (19.764). La de mediodía (36.383) era la del entorno heredado.

**Lo que añade cada herramienta.** Se quita una cada vez de la justa de ahora (15.197 fichas en esa pasada; sin ninguna, 11.128). Pesarlas de una en una engaña: en la primera pasada, sueltas sumaban 53.829 y juntas 24.346.

| Herramienta | Fichas que añade |
|---|---|
| `Bash` | 1.529 |
| `Read` | 714 |
| `Edit` | 344 |
| `Write` | 241 |
| `WebSearch` | 142 |
| `TaskStop`, `WebFetch` | 13 cada una |
| `NotebookEdit`, `LSP` | 3 y 2 |
| `ToolSearch` | −2.158 |

- Con `ToolSearch` en la lista, las demás viajan solo con su nombre. Por eso se queda aunque casi nadie lo llame, y por eso elegir por tarea entre cuadernos, LSP o leer una página no ahorra nada: son 18 fichas entre las tres.
- `Glob` y `Grep` no están en la lista: en Linux y macOS el binario busca desde `Bash` y no las ofrece, y nombrarlas las añade (1.562 fichas). En Windows sí se nombran, por si allí busca con ellas.
- El suelo son 11.128 fichas, el 73 % de la justa. De ahí, lo que escriben al arrancar los ganchos de los plugins de la cuenta son 23.568 caracteres, unas 5.900 fichas a cuatro caracteres por ficha (estimado, no medido). Un conector de un plugin sobrevive a `--strict-mcp-config` y pesa unas 650.

**Lo que se usa.** 16.634 llamadas a herramientas en 359 ficheros de sesión; 15.191 son nativas. La lista de trabajo cubre 14.913 de ellas, el 98,2 %. Lo que más se llamó de lo que queda fuera: `AskUserQuestion` 69, `StructuredOutput` 68, `Artifact` 38, `ScheduleWakeup` 26, `Workflow` 25, `SendUserFile` 19, `SendMessage` 16, `Grep` 9 y `Monitor` 1. Son las de preguntar por la interfaz de Claude Code, programar, publicar en claude.ai o hablar con otras sesiones, que el Taller no atiende; `Grep` hoy va dentro de `Bash`.

**Qué cambia en Esme.**
- **La justa enumera.** Claude Code se abre con `--tools` y 17 nombres: ejecutar (y leer o parar lo que corre de fondo), los ficheros, entender el código, la red y cargar las herramientas de la mente. Van también los nombres de otras versiones y de Windows; el binario ignora el que no conoce. Las herramientas de la mente no pasan por esa lista y siguen entrando.
- **Plan B, solo.** Si al arrancar el binario anuncia herramientas y entre ellas falta ejecutar, leer, editar o escribir, Esme lo reabre sin enumerar, quitando solo lo que el Taller no atiende, y repite la pregunta. Un cambio de nombres en el binario cuesta fichas, no deja a la tarea sin manos.
- **La prueba de cuenta va sin herramientas:** 11.132 fichas en vez de 19.764.
- **Un fallo que ya estaba:** cambiar de modelo o de mochila a mitad de tarea cerraba el proceso viejo, y su cierre tumbaba el turno del nuevo con «Claude Code se cerró sin terminar el turno». Arreglado, con su prueba.
- **«Mochila completa» no cambia:** lo devuelve todo.

**Cuánto es.** 4.561 fichas menos por llamada. En una tarea de 20 llamadas, cargar y releer la base pasa de unas 62.000 fichas equivalentes a unas 48.000 (escribir a 1,25 y releer a 0,1). Es poco al lado de la PR #45 (de 61.384 a 19.765). Lo que más vale es que la cifra ya no depende de desde dónde se abra Esme ni de lo que el binario añada mañana.

**Lo que no se midió.**
- Una tarea real del Taller con la lista. Las pruebas usan un binario de mentira; falta una tarea de verdad en el PC de operador.
- Windows: si allí el binario busca con `Glob` y `Grep`.
- La base con la mente de Esme conectada.
- Por qué queda fuera cada herramienta sale de leer cómo atiende Esme los permisos y los turnos, no de un fallo observado.
- La jaula de Esme no limpia las variables `CLAUDE…` cuando Esme misma se abre desde una sesión de Claude. Con la lista ya no pesa; queda como higiene.

**Lo siguiente en la base.** El suelo ya es casi todo de la cuenta: las instrucciones del binario, el `CLAUDE.md` de la persona y lo que escriben los ganchos de sus 109 plugins. Ninguna bandera documentada quita los ganchos de los plugins sin llevarse los de la persona, así que podarlos es un ajuste de su cuenta.

**Cómo repetirlo.**

```
python3 scripts/mochila_sesiones.py peso              # las siete filas, sin heredar la sesión desde la que se lanza
python3 scripts/mochila_sesiones.py herramientas      # lo que añade cada herramienta, quitándola de la justa
python3 scripts/mochila_sesiones.py peso --heredado   # como pesa abierto desde dentro de otra sesión de Claude
python3 scripts/mochila_sesiones.py usos              # qué se llamó de verdad en tus sesiones
```
