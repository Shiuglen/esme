# Revisión con prueba (13-nov-2026)

**La fila:** «Revisión de PR». Antes Esme: «No». Claude y Codex revisan sus PR con su propio modelo; Devin tiene Devin Review.
Ninguno corre las pruebas en la base y en la cabeza para saber qué rompió la PR, ninguno tira los hallazgos que apuntan
a líneas que no están en el diff, y todos revisan con el mismo laboratorio que escribió el código.

**Lo que hace Esme** (`app/src/main/revision/`):
1. **Lee el cambio:** una PR de GitHub (API REST, `fetch` inyectado; token de `gh auth token` o de la clave
   `propia:github` del llavero; una PR pública va sin token) o una rama local frente a su base (merge-base, como GitHub).
2. **Prueba los dos lados:** base y cabeza en worktrees desprendidos (la carpeta de la persona no se toca); de GitHub se
   traen solo los dos commits (`refs/pull/N/head`, también de forks; el token va por el entorno de git, nunca en la
   orden). Corre la orden de `comoComprobar` en cada lado, sin credenciales (`enjaular`), con `CI=1`, sin instalar de la
   red y con plazo (10 min). Lee qué pruebas fallan (vitest, jest, pytest, go, cargo) y clasifica: **rompe**, **arregla**,
   **ya estaba roto**, **limpia** o **sin saber**. Las dependencias instaladas de tu carpeta se prestan con un enlace.
3. **Revisa otro laboratorio:** el autor sale de la IA de la tarea de Esme que hizo la rama o de las firmas (Co-Authored-By,
   «Generated with Claude Code», Codex, Jules, Devin, Copilot). El revisor es el primer modelo de la casa de **otro
   laboratorio** (el que entrenó el modelo: un Claude por OpenRouter es Anthropic). Con A fondo o Máximo, un segundo de
   un tercer laboratorio; lo que ven los dos (mismo fichero, ±2 líneas) sube a confianza alta.
4. **Comprobación mecánica:** cada hallazgo `{ fichero, linea, severidad, problema, porque, sugerencia }` (zod) cuyo
   fichero:línea no es una línea añadida o de contexto de la cabeza se descarta y se cuenta (`fichero-fuera`,
   `linea-fuera`). El que dice «rompe las pruebas» cuando en la cabeza pasan se marca; el que nombra una prueba que la PR
   rompe se marca como confirmado.
5. **Recibo:** órdenes y resultados en base y cabeza, fallos por nombre, hallazgos válidos y descartados por motivo,
   revisores (laboratorio, fichas, error), autor e independencia, fichas, coste y tiempo. `verificado` solo si las
   pruebas corrieron en los dos lados, al menos un revisor respondió y todo superviviente apunta a una línea real;
   `sin-pruebas` si no; `falla` si ninguna IA respondió.
6. **Publicar:** solo con `publicar(id)`, una vez, como revisión `COMMENT` de GitHub con un comentario en cada línea y el
   pie «Revisión generada por Esme…». Una rama local no se publica.

**Seguridad:** en una PR de GitHub las pruebas corren código de otra persona: están **apagadas de serie** y se encienden
con `probar: true`. En una rama tuya, encendidas.

## `window.daimon.revision`
```ts
empezar({ url, carpeta? } | { carpeta, base, cabeza? }, { esfuerzo?, probar? }) → { ok, id } | { ok: false, error }
estado(id) → EstadoRevision | null      // hallazgos, descartados, recibo, publicada
lista() → EstadoRevision[]
publicar(id) → { ok, url } | { ok: false, error }
onProgreso(fn)                          // fases: leer, copias, base, cabeza, revisar, comprobar, lista
```
Tipos en `revision/tipos.ts`. Índice en `<datos>/revisiones/indice.json`; las copias se borran al acabar. Las fichas de
cada revisor van al Uso. No viaja ninguna herramienta en la mochila: 0 fichas fuera de cuando se pide una revisión.

## Comprobado
60 pruebas propias en 9 ficheros: diffs de muestra (dos trozos, renombres con y sin cambios, binarios, sin salto final,
borrados, nuevos, rutas con comillas, CRLF), API de GitHub falsa (leer, privada sin token, publicar con pie y comentarios
en línea, sin token no llama), git real en temporales (worktrees, traer `refs/pull/N/head` de un remoto `file://`,
carpeta intacta), un `npm test` real que pasa en la base y falla en la cabeza, revisores falsos (uno inventa una línea
y otro un fichero: descartados), la regla del otro laboratorio y el segundo revisor. Mutantes que caen: líneas válidas
(contar las borradas, no avanzar el número de contexto), descarte (aceptar línea o fichero fuera, juntar al mismo
revisor), elección (ignorar al autor, segundo del mismo laboratorio, autor de la tarea ignorado), clasificación
(lo ya roto como roto por la PR), recibo (verificado con un solo lado, superviviente fuera del diff), servicio (probar
una PR ajena de serie, publicar dos veces).

## Falta
- Sin estrenar con una PR real de GitHub ni con una IA real (todo con API, traída y revisores falsos).
- Sin interfaz (otro hilo la pinta).
- Los fallos por nombre solo para vitest, jest, pytest, go y cargo; con otro corredor se clasifica por código de salida.
- Una PR de GitHub sin carpeta local no tiene dependencias: su comprobación suele no correr (`sin-pruebas`). Instalar
  pediría red y permiso; no se hace.
- Diffs de más de 120.000 caracteres se cortan para el revisor (el recibo lo dice).
