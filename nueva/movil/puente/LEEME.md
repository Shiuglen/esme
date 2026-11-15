# Puente móvil de Esme

Un proceso que corre en el ordenador de la persona, habla en local con el harness (`esme-servidor`) y deja a los teléfonos **emparejados** ver y llevar sus tareas por la red local, con un canal **cifrado de extremo a extremo**. El diseño del canal, paso a paso y con lo que no garantiza, está en [`PROTOCOLO-MOVIL.md`](PROTOCOLO-MOVIL.md). Licencias: [`CREDITOS.md`](CREDITOS.md).

## Uso
```
cd nueva/movil/puente && npm install        # una vez
# 1) El harness en marcha (otro terminal): npm run servidor -- --ws   (en nueva/harness)
# 2) El puente, en la red local que elijas (nunca en todas por defecto):
node bin/esme-movil.mjs redes                       # qué redes hay
node bin/esme-movil.mjs servir --interfaz wlan0     # o la dirección, p. ej. 192.168.1.20
# 3) Las carpetas donde el móvil puede lanzar tareas (ninguna por defecto):
node bin/esme-movil.mjs carpetas permitir ~/proyectos/mi-web
# 4) Emparejar un teléfono: enseña el QR (caduca en 5 minutos, vale una vez) y espera
node bin/esme-movil.mjs emparejar
node bin/esme-movil.mjs telefonos                   # lista, con nombre y fecha
node bin/esme-movil.mjs revocar "Móvil de Ana"      # deja de poder conectarse al momento
```
Datos del puente: `--datos`, `$ESME_MOVIL_DATOS` o `~/.local/share/esme-movil` (carpeta 0700, ficheros 0600: `identidad.json` con la clave fija, `telefonos.json`, `pendiente.json`, `carpetas.json`, `puente.json`). Datos del harness (donde está su `servidor.json`): `--esme-datos`, `$ESME_DATOS` o `~/.local/share/esme-harness`. Puerto por defecto 47480 (`--puerto 0` lo elige el sistema).

## Qué hay
- `src/canal.ts` el cifrado (X25519 + tweetnacl): saludo, claves de sesión, contadores. Sin dependencias de Node.
- `src/cliente-movil.ts` **el cliente que importará la app de React Native**: emparejar a partir del QR, conectar, llamar a los métodos permitidos, recibir eventos y reconectar con `desde`. TypeScript puro (una prueba lo vigila). Su API está al final de este fichero.
- `src/lista-blanca.ts` qué puede pedir un teléfono (diez métodos y nada más).
- `src/puente.ts` el proceso: WebSocket en la interfaz elegida, saludo, lista blanca, una conexión al harness por teléfono. Importa del harness (sin tocarlo) `cliente/transportes.ts`, `protocolo/esquemas.ts` y `servidor/ficha.ts`.
- `src/almacen.ts` lo que se guarda en disco. `src/interfaz.ts` elegir la red. `src/anuncio.ts` Bonjour. `src/qr.ts` y `src/contenido-qr.ts` el QR. `src/cli/esme-movil.ts` la orden.

## Pruebas
`npm test` (vitest, 66 pruebas en 8 ficheros, unos 10 s) y `npm run tipos`. Las de punta a punta arrancan el harness de verdad (`esme-servidor --ws --falso --puerto 0` como proceso, en carpetas temporales) y un puente en `127.0.0.1` con puerto 0; todo se cierra al acabar (nunca el puerto 47321).
- `canal.test.ts` saludo, claves, nonces que no se repiten; repetido, reordenado, manipulado, cortado.
- `emparejar.test.ts` QR de un solo uso, caducado, usado dos veces (y a la vez), código equivocado (y cinco intentos), código nuevo anula el anterior, puente con otra clave, sin emparejar, revocar (y cortar la conexión viva), permisos 0600/0700, reiniciar el puente.
- `punta-a-punta.test.ts` emparejar y lanzar una tarea hasta ver su recibo, diferencia y aplicar; descartar; aprobaciones («denegar», «permitir una vez», «permitir siempre» rechazado); corte de conexión a mitad con `desde`; método fuera de la lista blanca rechazado **y sin llegar al harness**; carpetas no permitidas, enlaces, `modo: completo`, `red`; la ficha del harness no aparece en la red, en el registro del puente ni en sus ficheros; nada de lo que se hizo viaja en claro; solo escucha en la interfaz elegida; el cliente funciona con el `WebSocket` global.
- `ataques.test.ts` un espía que repite, reordena, manipula y corta tramas en los dos sentidos; saludos repetidos; basura, binarias, enormes; saludo lento; tope de conexiones sin saludar.
- `lista-blanca.test.ts`, `interfaz.test.ts`, `cliente-sin-node.test.ts` (el cliente no importa nada de Node), `cli-y-anuncio.test.ts` (la orden como proceso, la imagen del QR leída con jsQR, anuncio).

### Mutantes (se rompió la regla a mano y la prueba cayó; después se restauró)
20 reglas rotas a mano, una por una, con la suite entera (`/scratchpad` del que lo hizo; el guion cambia un trozo del fichero, corre las pruebas y lo restaura). Las 20 cayeron (una, la de `desde`, solo después de reforzar su prueba: ahora cuenta cuántas tramas reenvía el puente tras reconectar).
- **Cifrado:** las tramas sin cifrar (base64 del texto); el contador de nonce que no avanza; las mismas claves en los dos sentidos; no comprobar que el teléfono posee su clave fija; que una trama que no descifra no corte la conexión.
- **Caducidad y código:** aceptar un código caducado; caducidad de una hora en vez de cinco minutos; no gastar el código al usarlo; aceptar cualquier prueba del código.
- **Lista blanca:** dejar pasar cualquier método; añadir `sesion.cancelar`; permitir «permitir siempre» desde el teléfono; aceptar cualquier carpeta; aceptar el modo `completo`.
- **Quién entra:** un teléfono revocado que sigue vigente; entrar sin estar emparejado.
- **Red y ficha:** escribir la ficha en el registro del puente; escuchar en `0.0.0.0`; sin límite de tiempo en el saludo.
- **Cliente:** reconectar pidiendo `desde: 0` en vez de lo último visto.

## Lo que NO se comprobó
- **Un teléfono de verdad ni React Native**: el cliente se probó con el `WebSocket` de Node (global y el de `ws`). Falta la app y su generador de números aleatorios (`react-native-get-random-values`).
- **Bonjour en una red real**: en `127.0.0.1` no hay multicast, así que solo se probó que publica y se detiene sin colgarse y qué datos anuncia (con un anunciador falso). Que un teléfono lo encuentre en la red local queda sin comprobar.
- **Que la cámara del teléfono lea el QR de la terminal**: se comprobó que la imagen guardada se decodifica a lo mismo (jsQR), no con una cámara.
- **Revisión criptográfica externa**: el saludo es un diseño propio (ver `PROTOCOLO-MOVIL.md`, «Lo que NO se garantiza»).
- **Otros sistemas** (macOS, Windows) y **IPv6**: solo se probó en Linux con IPv4. `esme-movil servir` solo acepta direcciones IPv4 de las redes del ordenador.
- **Cargas grandes** (cientos de eventos por segundo a un teléfono, diferencias de muchos MiB) y el comportamiento con el teléfono en segundo plano (iOS/Android cortan los sockets).
- Si se usa a la vez con el servidor del harness reiniciado: el puente lee `servidor.json` en cada conexión de teléfono, así que un harness nuevo se coge solo; una tarea en curso del teléfono se corta (el cliente reconecta y vuelve a pedir `desde`).

## API de `src/cliente-movil.ts`
Ver las firmas en el informe de entrega; el fichero las documenta. Resumen: `emparejar(textoQr, { nombre })` → `{ emparejamiento, cliente }` (guardar `emparejamiento` en el llavero: lleva la clave secreta del teléfono); `conectar(emparejamiento)` → `ClienteMovil`; métodos `lista`, `leer`, `crearSesion`, `suscribir`, `dejarDeSeguir`, `responderAprobacion`, `diferencia`, `avisos`, `aplicar`, `descartar`; eventos con `eventos({ sesion })` (iterador asíncrono) o `alEvento(f)`; `estado`, `cerrar()`.
