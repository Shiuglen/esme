# Capacidades: una sola idea, con su fiabilidad medida (13-nov-2026)

## La fila que gana
«A2A (de agente a agente)» estaba en «No», y Esme no convertía una API con OpenAPI en herramientas. MCP describe herramientas, pero no dice cuáles funcionan. Ahora todo es una **capacidad**: venga de MCP, de una API con OpenAPI, de un programa de tu ordenador o de otro agente por A2A. Cada uso se apunta (solo números) y Esme elige por **fiabilidad medida**: la cota inferior de Wilson, con aviso si se está estropeando. Claude, ChatGPT, Devin y Hermes conectan herramientas, pero ninguno las ordena por lo que han acertado de verdad ni las junta bajo una sola idea neutral.

## Qué hay (`app/src/main/capacidades/`)
- `tipos.ts`: `Capacidad`, `Resultado` y la API del puente (solo tipos).
- `fiabilidad.ts`: Wilson al 95 %, «se estropea» (los intervalos de las últimas 10 y de su historia ya no se tocan, con 20 usos como mínimo) y el ranking. El libro va en `<datos>/capacidades/usos.jsonl` (rota a los 2 MB y guarda una generación anterior). Cada línea se arma campo a campo: ni la entrada, ni la salida, ni el mensaje de un fallo.
- `openapi.ts`: OpenAPI 3.0 y 3.1, en JSON o YAML (`js-yaml`, MIT). Da una capacidad por operación. Resuelve los `$ref` locales y corta los ciclos. Los nombres quedan saneados. El tope es de 40 operaciones; si hay más, devuelve las etiquetas para elegir. Acepta apiKey (en cabecera o en query), bearer y basic, con el secreto sacado del llavero en el momento de llamar. **La jaula de host:** solo se llama al origen y a la ruta del servidor; una redirección fuera se rechaza. GET y HEAD son 'read'; lo demás es 'execute'. La respuesta se recorta a 20.000 caracteres.
- `programas.ts`: un manifiesto con la orden, los argumentos y los parámetros tipados. Usa `spawn` sin shell, valida cada parámetro, rechaza un «-» inicial (salvo que el manifiesto diga `guion`) y pasa un entorno mínimo (tus claves no viajan). Tiene plazo y tope de salida.
- `a2a-cliente.ts`: A2A 1.0 según la especificación clonada. Lee `/.well-known/agent-card.json` y toma la primera interfaz JSONRPC o HTTP+JSON. Manda `A2A-Version: 1.0` y usa `SendMessage` con `returnImmediately`, luego `GetTask` hasta un estado final o de pausa; pasado el plazo, `CancelTask`. Da una capacidad por habilidad.
- `mcp.ts`: envuelve las herramientas MCP ya conectadas sin tocar su cliente. Son siempre 'execute', y un «nunca» tuyo sigue bloqueando.
- `registro.ts`: junta las fuentes, guarda `fuentes.json` y las especificaciones (los secretos van al llavero como `cap:<fuente>`) y pasa cada `ejecutar` por el libro. Para buscar, la nota es relevancia × (0,4 + 0,6 × fiabilidad); lo nuevo entra con 0,5.
- `para-la-ia.ts`: **dos herramientas, y no cien**: `buscar_capacidad {consulta, k?}` y `usar_capacidad {id, entrada}`. Sus descripciones y esquemas ocupan **930 caracteres (~250 fichas) fijos**, haya 3 capacidades o 3.000. Solo entran en la mochila si hay algo tuyo añadido y encendido. Mirar no pregunta. Actuar pasa por la ventana de permiso en la conversación (con «siempre» por capacidad) y por el permiso de la tarea en el motor propio. Si una capacidad falla, la respuesta propone otras parecidas.
- `ipc.ts`: registra los canales y los engancha en `chat.ts` y en el motor propio (`DepsPropio.capacidades`).

## `window.daimon.capacidades`
`lista()`, `anadirOpenApi({ url | texto, nombre?, auth?, servidor?, etiquetas?, operaciones? })`, `anadirPrograma(manifiesto)`, `anadirAgente(url, { nombre?, token? })`, `encender(id, si)` (para una fuente entera o para una capacidad suelta), `quitar(id)` (borra también su secreto), `probar(id, entrada)` (cuenta como un uso) y `fiabilidad(id?)`.

## Qué se comprueba
Hay 89 pruebas propias en 7 ficheros: especificaciones de muestra en JSON y YAML (con `$ref`, un ciclo y autenticación), un `fetch` falso que mira la URL, las cabeceras y el cuerpo, un intento de inyección en un programa (`node` de verdad) y un agente A2A falso en 127.0.0.1:0 que habla los dos enlaces. Las dos herramientas se prueban de punta a punta. Se hicieron unos 40 mutantes y todos caen: la jaula (redirección, origen y ruta), el shell, el guion, el entorno, Wilson, «se estropea», el ranking, solo números, la rotación, `CancelTask`, `A2A-Version`, el tenant, el permiso, el bloqueo y que no entren sin nada encendido.

## Qué falta
- No se ha probado contra una API, un agente A2A ni un servidor MCP reales.
- `cerrarTarea` (que el recibo de la tarea marque los usos como comprobados) está hecho y probado en el libro, pero el Taller aún no lo llama, y el motor propio no pasa la clave de la tarea.
- No hay skills como capacidades.
- No hay gRPC ni streaming (SSE) de A2A, ni OAuth2 para OpenAPI.
- La interfaz la pinta otro hilo.
