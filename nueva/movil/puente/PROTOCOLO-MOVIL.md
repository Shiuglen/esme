# El canal del móvil

Cómo habla un teléfono con el puente de Esme en el ordenador. Todo viaja por un WebSocket de la red local, pero **la seguridad no depende de la red**: cada mensaje va cifrado de extremo a extremo entre el teléfono y el puente. Lo que sale del canal hacia el harness (el motor de Esme) no sale del ordenador.

Piezas: `src/canal.ts` (cifrado, sin dependencias de Node), `src/cliente-movil.ts` (lo que importa la app), `src/lista-blanca.ts` (qué puede pedir un teléfono), `src/puente.ts` (el proceso del ordenador).

## 1. Qué hay y quién lo sabe
| Dato | Dónde | Sale del ordenador |
|---|---|---|
| Clave fija del puente (X25519): pública y secreta | `identidad.json` del puente (0600) | La pública va en el QR; la secreta, nunca |
| Clave fija del teléfono (X25519) | la app (llavero); la pública, en `telefonos.json` del puente | La pública, al emparejar, cifrada |
| Código de emparejar (128 bits, un solo uso, 5 minutos) | `pendiente.json` (0600) y el QR | Solo por el QR (la cámara), nunca por la red |
| Ficha del harness | `servidor.json` del harness (0600) | **Nunca**: el puente la lee y la usa en 127.0.0.1 |

## 2. El QR
El texto del QR es `esme-movil:` + base64url de este JSON:
```
{ "v": 1, "a": ["192.168.1.20:47480"], "k": "<clave pública del puente, base64url>", "c": "<código, base64url>", "n": "Esme en mi-ordenador", "x": <hora en ms a la que caduca> }
```
`esme-movil emparejar` lo dibuja en la terminal y lo guarda como PNG (0600) en la carpeta del puente; lo borra al terminar. Un código nuevo anula el anterior. El teléfono comprueba `x` antes de conectar; el puente lo comprueba otra vez.

## 3. El saludo (dos mensajes, texto JSON)
Notación: `DH(a, B)` = `nacl.box.before` (X25519 + HSalsa20). `KDF(etiqueta, partes…)` = SHA-512 de `"esme-movil/1/" + etiqueta` y cada parte precedida por su longitud (4 bytes), recortado a 32 bytes. `caja(clave, etiqueta, texto)` = `nacl.secretbox` con un nonce fijo derivado de la etiqueta; **solo se usa con claves que valen para un único mensaje** (nacen de una clave efímera nueva). P = clave fija del teléfono; B = clave fija del puente; e = efímera del teléfono; eb = efímera del puente.

**Mensaje 1, teléfono → puente** (la única parte en claro es la clave efímera):
```
{ "t": "hola", "v": 1, "ep": base64(e.pública), "c": base64(caja(K1, "hola", cuerpo)) }
K1 = DH(B.pública, e.secreta)
cuerpo = { "pf": base64(P.pública), "nombre": "Móvil de Ana",
           "aut": base64(secretbox("fija", nonce fijo, KDF("aut", Ks, th))),         Ks = DH(B.pública, P.secreta), th = KDF("transcripcion", B, e, P)
           "prueba": base64(KDF("codigo", código, B, e, P)) }                            solo al emparejar
```
El puente abre con `DH(e.pública, B.secreta)` (= K1). `aut` demuestra que el teléfono **posee** la clave fija que dice tener (solo quien conoce P.secreta calcula `Ks`). `prueba` demuestra que conoce el código **sin enviarlo**: es un hash atado a B, e y P, así que no sirve en otro intento ni para otra clave, y no permite recuperar el código.

**Qué hace el puente:**
- *Emparejar* (hay `prueba`): hay código pendiente y no caducó; la prueba coincide (comparación en tiempo constante); entonces **gasta el código antes de nada** y registra P con su nombre y fecha. Cinco pruebas equivocadas anulan el código. Es una sección crítica: con dos teléfonos a la vez gana uno.
- *Conectar* (sin `prueba`): P tiene que estar en la lista de emparejados.

**Mensaje 2, puente → teléfono**, cifrado con la misma K1 (solo quien tenga B.secreta puede):
```
{ "t": "listo", "c": base64(caja(K1, "listo", { "ok": true, "eb": base64(eb.pública), "puente": "Esme en mi-ordenador" })) }
{ "t": "listo", "c": base64(caja(K1, "listo", { "ok": false, "motivo": "codigo-caducado" | "codigo-usado" | "codigo-invalido" | "demasiados-intentos" | "no-emparejado" })) }
```
Si el teléfono no logra abrirlo, **no cree** al interlocutor (no es el puente del QR). Tras un rechazo, el puente cierra con el código 4401.

**Claves de sesión** (las dos puntas, tras el mensaje 2):
```
base = KDF("sesion", K1, Ks, DH(eb.pública, e.secreta), th, eb.pública)
teléfono→puente: KDF("telefono-a-puente", base)      puente→teléfono: KDF("puente-a-telefono", base)
```
Las tres combinaciones de DH dan: autenticación del puente (K1), autenticación del teléfono (Ks) y secreto hacia adelante (efímera con efímera: si un día se roba una clave fija, las conversaciones pasadas siguen cerradas).

## 4. Los mensajes
Después del saludo, cada trama del WebSocket es **texto**: el base64 de `nacl.secretbox(JSON, nonce, clave del sentido)`. El nonce son 24 bytes con un **contador de 64 bits** (grande-endian) en los 8 últimos, que arranca en 0 en cada sentido y sube de uno en uno. El contador no viaja: cada punta lleva la cuenta de lo que espera.

Consecuencias, todas comprobadas por las pruebas:
- Un nonce no se repite nunca con la misma clave (la clave es nueva en cada conexión y el contador solo sube).
- Un mensaje **repetido, adelantado, perdido, reordenado o manipulado** no descifra. Quien lo recibe **corta la conexión** (4400 en el puente). Nada se ejecuta. El teléfono reconecta con claves nuevas y pide `desde` (sección 6).
- Una trama de un sentido no vale en el otro (claves distintas).
- Binarias, vacías, de más de 2 MiB o que no sean base64 se rechazan.

## 5. Qué circula dentro: el mismo protocolo del harness (JSON-RPC 2.0)
Peticiones del teléfono `{ "jsonrpc": "2.0", "id": n, "method": …, "params": {…} }`; respuestas `{ id, result }` o `{ id, error: { code, message } }`; eventos `{ "method": "evento", "params": { "sesion", "seq", "evento" } }` (igual que en el harness: `seq` empieza en 1 y sube de uno en uno por tarea). No hay lotes ni notificaciones del teléfono.

**Lista blanca** (todo lo demás da `-32601` y **no llega al harness**):
| Método | Para qué | Límites que añade el puente |
|---|---|---|
| `sesion.lista`, `sesion.leer` | ver tareas y lo que hicieron | — |
| `eventos.suscribir`, `eventos.cancelar` | eventos en vivo, con `desde` | — |
| `aprobacion.responder` | contestar aprobaciones | solo `permitir-una-vez` y `denegar` (`-32602` si no): «permitir siempre» deja una regla permanente y eso se decide en el ordenador |
| `copia.diferencia`, `copia.avisos` | diferencias y avisos del recibo | — |
| `copia.aplicar`, `copia.descartar` | aplicar o descartar | — |
| `sesion.crear` | lanzar una tarea | la carpeta, ya resuelta (`realpath`), tiene que ser una de las permitidas para el móvil o estar dentro (`-32070` si no); sin `modo: "completo"` ni `red: true` (`-32602`); al harness se le pasa la ruta ya resuelta |

El recibo llega como evento (`recibo`, y `verificacion.recibo` si hay verificación). Códigos propios: `-32600` forma mala, `-32601` método no permitido, `-32602` datos no válidos, `-32070` carpeta no permitida, `-32071` demasiadas peticiones a la vez (64), `-32072` Esme no está disponible en el ordenador. Los errores del harness pasan tal cual.

El puente abre **una conexión al harness por cada teléfono conectado** (con su ficha, en 127.0.0.1), así `desde` y las suscripciones son de ese teléfono y se cierran con él. Las tareas siguen aunque el teléfono se desconecte.

## 6. Reconexión
Si la conexión cae, el cliente reconecta solo (espera creciente, prueba la última dirección buena, las del QR y las que le dé `descubrir`), vuelve a saludar (claves nuevas) y vuelve a pedir `eventos.suscribir { sesion, desde: último seq visto }` de cada tarea que seguía. Lo perdido llega **una vez y en orden**; lo ya visto se descarta por `seq`; si detecta un hueco, vuelve a pedir. Las peticiones en vuelo al caerse fallan (`conexion-perdida`): no se reintentan solas porque no se sabe si el puente las ejecutó.
Si al reconectar el puente dice `no-emparejado`, el cliente pasa a `revocado` y no insiste.

## 7. Revocar
`esme-movil revocar <id|nombre>` borra al teléfono de la lista. El puente lo comprueba en cada mensaje y cada segundo: la conexión viva se corta (4403) y no vuelve a entrar. Hay que emparejar de nuevo con un QR nuevo.

## 8. Red local
El puente escucha solo en la dirección que se elige (`--interfaz`); `0.0.0.0` y `::` se niegan salvo `--permitir-todas-las-redes`. Se anuncia por Bonjour (`_esme-movil._tcp`) con la huella de su clave (`id`) y su nombre; nada secreto. Hasta 16 conexiones y 8 sin saludar; el saludo debe llegar en 10 s.

## 9. Lo que NO se garantiza
- **El diseño del saludo es propio** (sobre primitivas auditadas) y **no ha pasado por una revisión criptográfica externa**. Está pensado como Noise «IK con código», pero no es Noise. Conviene que lo revise alguien con experiencia antes de abrirlo a más gente.
- **Quien ve el QR (o su imagen) en los 5 minutos de vida del código puede emparejarse.** Es inherente a emparejar por QR: el código sale por la cámara, no por la red. La imagen se guarda 0600 y se borra al acabar.
- **Sin emparejar de verdad no hay secreto hacia el puente impostor**, pero tampoco ganancia: el teléfono no cree una respuesta que no pudo cifrar quien tiene la clave del puente.
- **Metadatos**: quien mira la red local ve que hay un teléfono hablando con el puente, cuándo y cuántos bytes (las tramas se pueden contar y medir). No ve nada de dentro. No hay relleno (padding).
- **Un teléfono emparejado ve todas las tareas** del ordenador (también las que no lanzó) y puede aplicar o descartar sus cambios y contestar sus aprobaciones «una vez». Lo que NO puede: cancelar, cambiar de modelo, tocar el modo sin protección, dar internet, crear tareas fuera de las carpetas permitidas, ni ninguna otra cosa del harness.
- **El puente y la ficha**: quien controle el ordenador (mismo usuario) controla todo; el puente no defiende de eso.
- **Tiempo**: el reloj del ordenador decide cuándo caduca el código; el del teléfono solo lo comprueba por comodidad.
- **mDNS**: el anuncio se puede ver y falsificar en la red local. No importa para la seguridad (la clave se comprueba al saludar) pero un tercero puede impedir que el teléfono encuentre el puente.
