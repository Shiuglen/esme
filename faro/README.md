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
- **El panel del creador**: personas, papeles, versiones, llaves de publicar, opiniones y registro.

Node 24 LTS (o 22.18 o posterior) ejecuta el TypeScript tal cual: no hay compilación ni módulos nativos. La base es
SQLite (`node:sqlite`) en un solo fichero.

## Probarlo en tu máquina

```bash
cd faro && npm ci
npm run faro -- crear-creador --correo tu@correo   # la primera vez
npm start                                          # http://localhost:8787 (los códigos del correo salen aquí)
npm test && npm run typecheck                      # 102 pruebas (3 más con FARO_CADDY)
```

## Desplegarlo

Las passkeys quedan atadas al dominio de `FARO_URL`, o al de `FARO_RP_ID` si lo pones. Si cambias de dominio después,
todos tienen que crear la suya otra vez. Con un dominio propio, pon `FARO_RP_ID` en el dominio raíz (`esme.app` para
`https://cuentas.esme.app`): así el Faro puede cambiar de subdominio sin que nadie rehaga nada. Con una dirección gratis
(`*.ts.net`, `*.duckdns.org`) no se puede: van atadas al nombre entero.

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
| `FARO_LLAVES_VERSIONES` | El fichero con las llaves públicas que firman versiones (`<datos>/llaves-versiones.pem` por defecto). |
| `FARO_ESTABLE_PUBLICO` | `1`: la versión estable se descarga sin cuenta. Esme Dev siempre pide ser del equipo. |
| `FARO_PROXY_CONFIABLE` | `1` detrás de Caddy: la IP del visitante es la última de `X-Forwarded-For`. |
| `FARO_NOMBRE` | El nombre que aparece en correos y páginas (`Esme`). |

`FARO_CORREO=consola` no manda correos: escribe cada código y cada enlace para entrar en el registro del servidor. Es
para probar en tu máquina (sin `FARO_CORREO` y en localhost, es lo que usa). Con https también arranca, para un Faro de
prueba, pero avisa al arrancar y en `faro comprobar`: quien lea ese registro puede entrar en cualquier cuenta.

`faro comprobar` enseña la configuración que ve el Faro, sin secretos, y sus avisos.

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

Si una subida se corta, `publicar` sigue donde se quedó. Un instalador que cambie después de firmarlo no entra.

## Copias de seguridad

```bash
faro copia --a /ruta/nueva                 # con el Faro en marcha; se comprueba al terminar
faro copia --a /ruta/nueva --sin-ficheros  # sin instaladores (no cambian nunca: se copian aparte)
```

La copia contiene la base (un solo fichero), el `secreto`, las llaves públicas de versiones y los instaladores. Con el
despliegue sin Docker se hace cada noche en `/var/backups/esme-faro` (`desplegar/copia-noche.sh`): en `diarias/`, todo
menos los instaladores, de las que se guardan las 14 últimas y la última de cada semana hasta 8 semanas; en
`ficheros/`, cada instalador una sola vez. Con Docker no hay copia programada: lánzala tú o con un temporizador.
Las copias no salen de la máquina ni van cifradas: eso falta.

La copia lleva el secreto del servidor: guárdala como guardarías la carpeta de datos. La llave privada de los tokens no
viaja en ella: quien se lleve una copia no puede fabricar tokens. Un Faro restaurado crea otra al arrancar; los tokens
viven 10 minutos y la app renueva el suyo con su refresco, así que nadie lo nota.

Para restaurar, para el Faro y copia `faro.db`, `secreto`, `llaves-versiones.pem` (si está) y `ficheros/` a la carpeta
de datos (0600 y 0700). Luego arráncalo.

## Mantenimiento

- `faro rotar-llave`: crea una llave nueva para los tokens de la app. La vieja ya no firma y deja de valer en 10
  minutos, lo que vive un token. Si crees que alguien la tiene (se filtró la base o una copia vieja), usa
  `faro rotar-llave --comprometida`: la borra al momento y sus tokens dejan de valer ya. Las Esmes conectadas piden
  otro con su refresco, sin que nadie haga nada.
- `faro limpiar`: borra lo caducado. También se hace solo cada hora.
- `faro papel --correo … --papel equipo`: da acceso a Esme Dev. Lo mismo se hace desde el panel.
- `faro quitar-creador --correo …`: le quita el papel de creador a esa cuenta y la suspende, como `faro suspender`.
  Es lo que hay que hacer si un creador pierde el control de su cuenta. No deja sin creador: antes nombra otro con
  `faro crear-creador --correo …`, que avisa si ya había uno.
- `faro suspender --correo …`: suspende cualquier cuenta. Se cierran todas sus sesiones (también las de las apps), se
  revocan las llaves de publicar que creó y se anulan sus invitaciones sin usar. Dice qué cortó y qué invitaciones
  suyas ya se aceptaron, con la orden para suspender esas cuentas si no las mandaste tú. Para volver a activar a un
  creador, `faro crear-creador`; a cualquier otra persona, desde el panel. Lo cortado no vuelve: se crea de nuevo.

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
