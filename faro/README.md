# El Faro

El servidor de las cuentas de Esme y de sus versiones. Lo que hace y por qué está en
[la spec](../docs/superpowers/specs/2026-10-31-esme-dev-y-faro.md). Aquí está cómo se arranca, se despliega y se cuida.

- **Cuentas sin contraseña**: passkey, código o enlace por correo, Google y GitHub. Sesiones y dispositivos a la vista.
  Modo seguro durante 10 minutos para lo delicado.
- **Conectar Esme**: la app entra con el flujo de dispositivo (RFC 8628). Recibe tokens EdDSA de 10 minutos, con
  JWKS público y renovación con detección de reutilización.
- **Versiones firmadas**:
  - Esme sale por estable y beta; Esme Dev, solo por dev y solo para el equipo.
  - Las firma el creador con Ed25519 en su máquina. El Faro las comprueba, pero no puede fabricarlas.
  - La salida es escalonada (de 1 a 100 %) y se puede detener o retirar.
  - Se detiene sola si la versión tumba a quien la recibe (ver `FARO_FRENO_MINIMO`).
- **El informe de fallos** (`POST /v1/fallos`, formato `esme-fallos/1`): la app manda lo que falló, sin secretos ni
  rutas de casa, con o sin cuenta. El Faro lo agrupa por huella y lo guarda 180 días.
- **El panel del creador**: personas, papeles, versiones, llaves de publicar, opiniones, fallos y registro.

Node 24 LTS (o 22.18 o posterior) ejecuta el TypeScript tal cual: no hay compilación ni módulos nativos. La base es
SQLite (`node:sqlite`) en un solo fichero.

## Probarlo en tu máquina

```bash
cd faro && npm ci
npm run faro -- crear-creador --correo tu@correo   # la primera vez
npm start                                          # http://localhost:8787 (los códigos del correo salen aquí)
npm test && npm run typecheck                      # todas (las de Caddy, con FARO_CADDY=<ruta>)
npx playwright install chromium && FARO_NAVEGADOR=1 npm test   # y la del navegador de verdad
sudo FARO_APAGON=1 npx vitest run test/apagon.test.ts  # un corte de luz de verdad en un ext4 (losetup, python3)
```

## Desplegarlo

Las passkeys quedan atadas al dominio de `FARO_URL`, o al de `FARO_RP_ID` si lo pones. Si cambias de dominio después,
todos tienen que crear la suya otra vez. Con un dominio propio, pon `FARO_RP_ID` en el dominio raíz (`esme.app` para
`https://cuentas.esme.app`): así el Faro puede cambiar de subdominio sin que nadie rehaga nada. Con una dirección gratis
(`*.ts.net`, `*.duckdns.org`) no se puede: van atadas al nombre entero.

**En tu PC, gratis y sin sudo** (para probar con unas pocas personas antes de tener servidor):

```bash
faro/desplegar/en-tu-pc.sh            # instala, arranca y abre https://esme-faro.<tu-red>.ts.net con Tailscale Funnel
~/.local/share/esme-faro/bin/esme-faro crear-creador --correo tu@correo
faro/desplegar/en-tu-pc.sh estado     # y «parar» para pararlo (los datos se quedan)
```

Monta un Tailscale propio en modo usuario, como una máquina más de tu red llamada `esme-faro`, y el Faro como servicio
de systemd de tu usuario. La primera vez te pide dos cosas en el navegador: entrar en Tailscale y permitir Funnel. La
dirección es del nombre `esme-faro`, no del PC: si luego el Faro se muda a un servidor que se llame igual en tu red,
la dirección y las passkeys siguen valiendo. El correo sale en el registro (`journalctl --user -u esme-faro -f`) hasta
que pongas `FARO_CORREO=smtp` en `~/.config/esme-faro/faro.env`.

**Con Docker**: la imagen está fijada por su huella y Caddy saca el certificado solo.

```bash
cd faro/desplegar
cp faro.env.ejemplo faro.env && $EDITOR faro.env   # dominio, correo SMTP, Google/GitHub
docker compose up -d --build
docker compose exec faro node --disable-warning=ExperimentalWarning src/cli.ts crear-creador --correo tu@correo
```

El contenedor corre como `node`, con el sistema de ficheros de solo lectura, sin capacidades y con 512 MB. Los datos
viven en el volumen `faro-datos`. Para que el Faro vea la IP real de cada visitante (cuenta para los límites), Docker
tiene que publicar los puertos con iptables, que es lo normal. Con el proxy de espacio de usuario
(`"userland-proxy": true` sin iptables), todos parecen venir de la misma IP.

**Sin Docker** (systemd + Caddy, como la mente de equipo):

```bash
faro/desplegar/desplegar.sh ubuntu@servidor --env faro.env --llave ~/.ssh/id_ed25519_esme
ssh ubuntu@servidor sudo -u esme-faro esme-faro crear-creador --correo tu@correo
```

El script:
- Instala Node 24.22.2 desde nodejs.org, comprobado contra la huella que lleva escrita.
- Deja el código en `/opt/esme-faro` como root, así que el servicio no puede cambiarlo.
- Deja los datos en `/srv/esme-faro` (0700) y la configuración en `/etc/esme-faro/faro.env` (0640).
- Monta el servicio cerrado (`systemd-analyze security`: 1,5, «OK»), la copia de cada noche y la puerta en Caddy.

Es idempotente: si el Faro nuevo no responde, vuelve al código de antes. Para actualizar, vuelve a lanzarlo; sin `--env`
conserva la configuración.

## Configuración (variables de entorno)

| Variable | Qué es |
|---|---|
| `FARO_URL` | El origen público, `https://dominio` sin ruta (http solo en localhost). Es el dominio de las passkeys si no pones `FARO_RP_ID`. |
| `FARO_RP_ID` | Opcional: el dominio de las passkeys, el de `FARO_URL` o uno que lo contenga (`esme.app`). |
| `FARO_DATOS` | La carpeta de datos (`datos/` por defecto): `faro.db`, `secreto`, `ficheros/`. |
| `FARO_PUERTO`, `FARO_HOST` | Dónde escucha. Por defecto, `8787` en `127.0.0.1`. |
| `FARO_CORREO` | Cómo sale el correo: `smtp` o `consola`, nada más. Con `FARO_URL` en https es obligatoria: sin ella el Faro no arranca. |
| `FARO_SMTP_URL`, `FARO_REMITENTE` | El correo de verdad, con `FARO_CORREO=smtp`. |
| `FARO_GOOGLE_ID`/`_SECRETO`, `FARO_GITHUB_ID`/`_SECRETO` | Entrar con Google y GitHub. La vuelta es `https://<dominio>/entrar/google/vuelta` (o `github`). |
| `FARO_APPLE_ID`, `_EQUIPO`, `_LLAVE_ID`, `_LLAVE` | Entrar con Apple: el Services ID, el Team ID, el Key ID y la llave `.p8` en una línea. Ver «Entrar con Apple». |
| `FARO_CUENTA_OBLIGATORIA` | `1`: la app pide entrar al abrirse, sin «Ahora no». Por defecto solo lo propone. |
| `FARO_LLAVES_VERSIONES` | El fichero con las llaves públicas que firman versiones (`<datos>/llaves-versiones.pem` por defecto). |
| `FARO_ESTABLE_PUBLICO` | `1`: la versión estable se descarga sin cuenta. Esme Dev siempre pide ser del equipo. |
| `FARO_PROXY_CONFIABLE` | `1` detrás de Caddy: la IP del visitante es la última de `X-Forwarded-For`. |
| `FARO_NOMBRE` | El nombre que aparece en correos y páginas (`Esme`). |
| `FARO_FRENO_MINIMO`, `FARO_FRENO_PORCENTAJE` | El freno de una tirada: una versión que está saliendo se detiene sola si en 48 h tienen fallos graves al menos ese número de instalaciones (`2`) y ese porcentaje de las activas en ella (`25`). `FARO_FRENO_MINIMO=0` lo apaga. |
| `FARO_FIRMADOS` | Desde qué versión lleva cada sistema la firma de Microsoft o de Apple (`win-x64@0.3.0,mac-arm64@0.3.0`). Con ella, `/descargas` deja de explicar el aviso de SmartScreen o de Gatekeeper; sin ella, lo explica. |

`FARO_CORREO=consola` no manda correos: escribe cada código y cada enlace para entrar en el registro del servidor. Es
para probar en tu máquina (sin `FARO_CORREO` y en localhost, es lo que usa). Con https también arranca, para un Faro de
prueba, pero avisa al arrancar y en `faro comprobar`: quien lea ese registro puede entrar en cualquier cuenta.

`faro comprobar` enseña la configuración que ve el Faro, sin secretos, y sus avisos.

Cada proveedor va entero o no va: con una pieza a medias (el id de Google sin su secreto, tres de las cuatro de Apple)
el Faro no arranca y dice cuál falta.

### Entrar con Apple

Hace falta una cuenta de Apple Developer (99 $ al año). En [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers):

1. Un **Services ID** (por ejemplo `app.esme.cuentas`) con «Sign in with Apple». En su configuración, el dominio del
   Faro y la vuelta `https://<dominio>/entrar/apple/vuelta`, escrita tal cual. Ese Services ID es `FARO_APPLE_ID`.
2. Una **llave** con «Sign in with Apple» (Keys). Apple da un fichero `AuthKey_XXXXXXXXXX.p8` que **solo deja bajar una
   vez**: guárdalo fuera del servidor también. Las 10 letras son `FARO_APPLE_LLAVE_ID`; el Team ID (arriba a la
   derecha de la cuenta) es `FARO_APPLE_EQUIPO`.
3. `FARO_APPLE_LLAVE` es lo que hay dentro del `.p8`, en una línea (así vale igual en systemd, Docker y la terminal):
   `grep -v -- ----- AuthKey_XXXXXXXXXX.p8 | tr -d '\n'`.
4. Si Apple pide verificar el dominio, deja el fichero que da, `apple-developer-domain-association.txt`, en la carpeta
   de datos: el Faro lo sirve en `/.well-known/`.

Quien oculta su correo con Apple entra con una dirección `@privaterelay.appleid.com`. Para que le lleguen los códigos
por correo, registra tu remitente (`FARO_REMITENTE`) en «Sign in with Apple for Email Communication», en la misma web.

Apple vuelve con un POST desde su sitio (es la única forma de que dé el nombre). Ese POST no trae las cookies del Faro,
así que el Faro no comprueba nada en él: lo convierte en un GET a sí mismo, que sí las trae, y ahí comprueba el
`state`, cambia el código por el token con un `client_secret` firmado con la llave (dura cinco minutos) y verifica el
`id_token` (emisor, destinatario, caducidad y `nonce`) contra las llaves de Apple.

## Publicar una versión

En **tu** máquina, nunca en el servidor ni en la CI:

```bash
node scripts/esme-versiones.mjs llaves                 # una vez; la pública va a la app y al Faro
export FARO_LLAVE_PUBLICAR=…                           # panel › Llaves, o «faro llave-publicar --nombre portátil»
node scripts/esme-versiones.mjs firmar --dir app/dist --producto esme --canal beta --notas notas.md
node scripts/esme-versiones.mjs publicar --dir app/dist --faro https://dominio --porcentaje 10
node scripts/esme-versiones.mjs salida --faro https://dominio --id v_… --porcentaje 100
```

La llave privada vive en `~/.config/esme-versiones/privada.pem` (0600). Si se pierde, se crea otra con `--forzar`.
Las dos públicas conviven en la app hasta que todos hayan actualizado, así que nadie se queda sin actualizaciones.

Los instaladores suben a trozos de 8 MiB (`PUT … /ficheros/<nombre>` con `Content-Range`), así que una línea lenta no
se topa con los 5 minutos que el servidor da a cada petición. Si un trozo se pierde, `publicar` le pregunta al Faro
por dónde va (`GET` a la misma ruta), reintenta hasta 8 veces seguidas y sigue desde ahí; si se rinde, basta
ejecutarlo otra vez, que lo ya subido se queda en `<datos>/subiendo/` (una subida que nadie retoma se borra a la
semana). Con el último trozo, el Faro comprueba el fichero entero contra el SHA-512 firmado: un instalador que cambie
después de firmarlo no entra, ni entero ni a trozos.

## Copias de seguridad

```bash
faro copia --a /ruta/nueva                 # con el Faro en marcha; se comprueba al terminar
faro copia --a /ruta/nueva --sin-ficheros  # sin instaladores (no cambian nunca: se copian aparte)
```

La copia contiene la base (un solo fichero), el `secreto`, las llaves públicas de versiones (de donde las lee el Faro:
`FARO_LLAVES_VERSIONES`, y dice cuántas lleva; si no lleva ninguna, avisa) y los instaladores. Con el
despliegue sin Docker se hace cada noche en `/var/backups/esme-faro` (`desplegar/copia-noche.sh`): en `diarias/`, todo
menos los instaladores, de las que se guardan las 14 últimas y la última de cada semana hasta 8 semanas; en
`ficheros/`, cada instalador una sola vez. Con Docker no hay copia programada: lánzala tú o con un temporizador.
Las copias no salen de la máquina ni van cifradas: eso falta.

Necesita sitio en dos sitios: en la carpeta de datos, lo que ocupa la base (ahí se prepara sin la llave privada de los
tokens), y en el destino, la base y los instaladores. En otro disco es mejor: en el mismo, la base ocupa el doble
mientras se prepara. Si no hay sitio, lo dice antes de empezar, con cuánto hace falta y dónde.

Cada fichero de la copia llega al disco antes de que la copia diga que está hecha, y `copia.json` se escribe lo último:
una copia está entera si lo tiene, y una carpeta sin él no es una copia. Si la copia falla, no deja nada en el destino
(ni la carpeta, si la creó ella). Si se corta de golpe (un SIGKILL, un apagón), lo que quede no tiene `copia.json`; si
es solo la base a medias (`.faro.db.parcial`, sin la llave privada), la siguiente copia en esa carpeta la recoge.

La copia lleva el secreto del servidor: guárdala como guardarías la carpeta de datos. La llave privada de los tokens no
viaja en ella: quien se lleve una copia no puede fabricar tokens. Un Faro restaurado crea otra al arrancar; los tokens
viven 10 minutos y la app renueva el suyo con su refresco, así que nadie lo nota.

Para restaurar, para el Faro y copia `faro.db`, `secreto` y `ficheros/` a la carpeta de datos (0600 y 0700), y
`llaves-versiones.pem` (si está) a donde el Faro restaurado lee las llaves: la carpeta de datos, o el fichero de
`FARO_LLAVES_VERSIONES` si su `faro.env` lo pone en otro sitio (si no, no las encuentra). Luego arráncalo. Con un
`secreto` vacío o corto (una copia que no llegó entera al disco) el Faro no arranca y lo dice: usa el de otra copia.

## Mantenimiento

- `faro rotar-llave`: crea una llave nueva para los tokens de la app. La vieja ya no firma y deja de valer en 10
  minutos, lo que vive un token. Si crees que alguien la tiene (se filtró la base o una copia vieja), usa
  `faro rotar-llave --comprometida`: la borra al momento y sus tokens dejan de valer ya. Las Esmes conectadas piden
  otro con su refresco, sin que nadie haga nada.
- `faro limpiar`: borra lo caducado y lo que dejó en la carpeta de datos una copia cortada de golpe hace más de una
  hora (lleva la llave privada de los tokens, aunque solo lo puede leer el Faro). También se hace solo al arrancar y
  cada hora.
- `faro papel --correo … --papel equipo`: da acceso a Esme Dev. Lo mismo se hace desde el panel.
- `faro quitar-creador --correo …`: le quita el papel de creador a esa cuenta y la suspende, como `faro suspender`.
  Es lo que hay que hacer si un creador pierde el control de su cuenta. No deja sin creador: antes nombra otro con
  `faro crear-creador --correo …`, que avisa si ya había uno.
- `faro suspender --correo …`: suspende cualquier cuenta. Se cierran todas sus sesiones (también las de las apps), se
  revocan las llaves de publicar que creó y se anulan sus invitaciones sin usar. Dice qué cortó y qué cuentas tocó
  (las que cambió desde el panel y las que entraron con sus invitaciones), cada una con cómo está hoy y la orden que la
  devuelve a su sitio. Salen todas, primero las que hoy tienen más que una cuenta normal; de cada una, sus últimos
  cambios (el resto, en el registro del panel). Para volver a activar a un creador, `faro crear-creador`; a cualquier
  otra persona, desde el panel. Lo cortado no vuelve: se crea de nuevo.
  Las passkeys y las cuentas enlazadas (Google, Apple, GitHub) de esa cuenta no se borran al suspenderla: una cuenta
  suspendida no entra con nada, pero si se reactiva vuelven a valer. `faro suspender` y `faro quitar-creador` las
  enumeran (con la fecha y la IP desde la que se añadieron, si consta), junto con sus cambios de correo, y dicen cómo
  quitarlas. Si el correo ya no encuentra a nadie porque la cuenta lo cambió, dicen cuál tiene hoy.
- `faro quitar-accesos --correo …`: borra las passkeys y las cuentas enlazadas de esa cuenta, cierra todas sus
  sesiones y lo apunta en el registro. Para entrar le queda el código que llega a su correo. Hazlo antes de reactivar
  una cuenta que alguien robó.
- `faro crear-creador` sobre una cuenta suspendida que tiene passkeys o cuentas enlazadas no sigue sin que elijas:
  `--quitar-accesos` las borra (como `faro quitar-accesos`) y sigue; `--conservar-accesos` sigue y las deja. Con una
  cuenta nueva o activa no pide nada.
- Lo que la terminal enseña de la base (correos, nombres de passkeys y de llaves, proveedores, IPs) y lo que se escribió
  en la orden sale con lo invisible o de control escrito, como `\u{202e}`: no puede ocultar texto, cambiar el título de
  la ventana ni dar la vuelta a lo que se lee. Las órdenes que propone se pegan tal cual sin que la terminal ejecute
  nada de ellas (van entre comillas simples cuando hace falta), y un correo escrito así vale en `--correo`.
- Un correo con caracteres de control o invisibles ya no vale para dar de alta una cuenta, invitar, pedir un código ni
  cambiar de correo. Una cuenta de antes que tenga uno no recibe códigos (entra con sus passkeys o cuentas enlazadas),
  pero se sigue encontrando en la terminal, con su correo copiado del panel o como lo enseña la terminal, y se cambia o
  se suspende como cualquier otra. Quien la tiene la puede borrar desde su cuenta, escribiendo su correo.

Desde el panel un creador no puede quitar ni suspender a otro creador: si alguien le roba la sesión a uno, no puede
echar al otro. Eso se hace siempre en el servidor.

Una invitación sin usar se anula desde el panel (Invitaciones › Anular, en modo seguro): el enlace deja de servir.

El registro del panel enseña quién hizo cada cosa (un correo, una llave de publicar o la línea de órdenes del
servidor) y a quién le pasó. Abre en «Lo delicado»: papeles, planes, suspensiones, invitaciones, llaves, versiones y
todo lo que toca la cuenta de un creador (entradas, modo seguro, passkeys), también lo que hizo una cuenta mientras era
de creador aunque ya no lo sea. Ahí no entran las entradas fallidas, así que un aluvión de intentos no puede tapar
nada. «Todo» va por páginas y se filtra por evento. Una entrada con passkey fallida solo se apunta si había un reto
pedido antes, y la puerta tiene su límite por IP: peticiones vacías no llenan el registro.

## Los registros de Caddy

Algunos tokens viajan en la dirección: el enlace para entrar (`/entrar/enlace?t=…`), las invitaciones
(`/invitacion/<token>`), la vuelta de Google y GitHub (`?code=…`) y el código para conectar una Esme, que además va en
las redirecciones del Faro (la cabecera `Location`). El `Caddyfile` filtra sus registros: en la dirección y en
`Location`, todo lo que va desde «?» y el token de `/invitacion/` salen como «oculto», y el `Referer` no se guarda.
Caddy ya tapa solo las cookies y la cabecera `Authorization`. Si cambias el `Caddyfile`, deja el filtro en cada `log`.

Sin Docker, la puerta que escribe `desplegar.sh` no tiene registro de acceso, y con `handle_errors` Caddy contesta él
cuando el Faro no responde: así ese fallo no va a su registro general, que lo apuntaría con la dirección entera. El
registro de errores del propio Faro tampoco apunta el token de una invitación.

Para comprobarlo con un Caddy de verdad (valida el `Caddyfile` y le pasa tráfico): `FARO_CADDY=<ruta de caddy> npm test`.

`desplegar.sh` tampoco pasa los secretos de `faro.env` como argumentos de un programa (cualquiera en la máquina puede
leer los argumentos de otro): `esme-faro` los exporta y luego arranca Node.
