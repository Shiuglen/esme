# Esme Dev y el Faro: cuentas para todos, canales y versiones firmadas (31 oct 2026)

**Qué pidió el creador** (31-oct): «créame una aplicación tipo dev para que, cuando tengamos una versión base final,
podamos desarrollar las nuevas actualizaciones y cambios de todas las maneras» y «necesito inicios de sesión para los
usuarios». Y lo aclaró: **Esme Dev es cerrada** (solo él y los desarrolladores que él decida) y **las cuentas son para
todos los usuarios de Esme**, «para saber los usuarios y demás prácticas que hacen todos, como Claude y los demás».
«No te limites a lo que yo te digo y amplíate.»

## 1. Las cuatro piezas

| Pieza | Qué es | Dónde |
|---|---|---|
| **El Faro** | El servidor de Esme: cuentas, sesiones y dispositivos, canales y versiones firmadas, descargas, el buzón de los probadores y el panel del creador. No piensa (la regla de `esme-platform/docs/SYNC.md`): ni inferencia ni recuerdos. | `faro/` |
| **Esme Dev** | Otra edición de la app (`app.esme.dev`, «Esme Dev»): se instala **junto a** la Esme normal, con su propia carpeta de datos, su propia mente y su propio puerto, y recibe el canal `dev`. Solo la ven el creador y quien él haga «equipo». | `app/` (+ `electron-builder.dev.yml`) |
| **La cuenta en la app** | «Entrar» desde la app por el navegador (passkeys y Google funcionan de verdad allí), el plan reconocido solo, las actualizaciones verificadas y «Contar algo» para los probadores. | `app/src/main/cuenta`, `actualizar`, `opiniones` |
| **La llave de versiones** | Una llave Ed25519 propia (ni la de licencias ni la de la Tienda) que firma cada versión. La app solo instala lo que esa llave firmó. | `scripts/esme-versiones.mjs` |

## 2. Principios (lo que no se negocia)

1. **La mente sigue siendo tuya.** La cuenta no guarda recuerdos ni conversaciones. Lo local funciona sin red.
2. **Sin contraseñas, nunca.** Passkeys, código por correo (con enlace) y Google/GitHub.
3. **Un servidor comprometido no puede instalar nada.** La integridad de una versión sale de la firma del creador, no
   del Faro: el Faro decide *quién ve qué y cuándo* (canales, porcentaje, parar); la firma decide *qué es auténtico*.
4. **El Faro es tuyo y se lleva.** Un solo proceso Node con SQLite y una carpeta de datos; se despliega en cualquier
   VPS (Docker + Caddy, o systemd) y se traslada copiando la carpeta.
5. **Lo que falla, falla cerrado y lo dice.** Ninguna excepción tragada; cada cosa sensible deja rastro en el registro.

## 3. Papeles, planes y canales

| Papel | Quién | Canales |
|---|---|---|
| `usuario` | cualquiera que se registra (alta abierta) | `esme/estable` |
| `probador` | gente que prueba antes | `esme/estable`, `esme/beta` |
| `equipo` | desarrolladores que el creador elige | `esme/estable`, `esme/beta`, `esme-dev/dev` |
| `creador` | operador | todo, y el panel |

- **Producto** = la edición: `esme` (la normal) o `esme-dev`. **Canal**: `estable` y `beta` son de `esme`; `dev` es solo
  de `esme-dev`. Una versión firmada lleva los dos: no se puede servir una Dev como estable.
- **Plan** (`gratis`, `colaborador`, `pro`, `equipo`): un dato de la cuenta que la app enseña. Los precios y el cobro
  los decide el creador (la spec de planes y licencias sigue en pie); el cobro llegará por webhook de la tienda que haga
  de comerciante y solo cambiará este campo.
- **Estable sin cuenta**: la app comprueba actualizaciones de `esme/estable` **sin cuenta** (cuenta como instalación
  anónima: id aleatorio, versión y sistema; nada más). `beta` y `dev` exigen cuenta con papel. Las descargas desde la
  web exigen cuenta salvo que `FARO_ESTABLE_PUBLICO=1`.

## 4. Cómo se entra

### 4.1 Métodos
- **Correo**: escribes tu correo → te llega un **código de 6 cifras** y un **enlace**, válidos 10 minutos y de un solo uso
  (usar uno gasta el otro). El código se comprueba solo contra el intento de ese navegador (cookie del intento), con 5
  intentos. **El enlace no entra al abrirlo**: abre una página con un botón «Entrar» (los escáneres de correo abren
  enlaces solos). Si el correo no tiene cuenta, se crea al verificarlo (alta abierta). Adónde ir después de entrar
  (el «siguiente») se guarda con el intento y solo se sigue en el navegador que pidió el código: el enlace abierto en
  otro navegador entra igual, pero a la cuenta. Así quien pide un código para el correo de otra persona no elige adónde
  la lleva.
- **Passkey**: credenciales detectables (sin escribir el correo), `userVerification: required`, autocompletado
  condicional en el campo de correo. Se añaden desde la cuenta; se proponen nada más entrar por correo la primera vez.
- **Google y GitHub**: código de autorización con **PKCE + state** (y `nonce` en Google). Se enlaza con la cuenta del
  mismo correo **solo si el proveedor lo da como verificado**. Se activan si están `FARO_GOOGLE_*` / `FARO_GITHUB_*`.
- **Misma respuesta exista o no la cuenta**: «Si ese correo puede entrar, te hemos enviado un código».

### 4.2 Sesiones
- **Web**: cookie `__Host-faro_sesion` (HttpOnly, Secure, SameSite=Lax, ruta `/`), valor aleatorio de 32 bytes; en la
  base solo su SHA-256. Caduca a los 14 días sin uso y a los 60 como mucho.
- **Modo seguro** («sudo»): borrar la cuenta, cambiar papeles, invitar, crear llaves de publicar y tocar versiones exige
  haber entrado hace menos de 10 minutos; si no, `/reautenticar` (passkey o código).
- **Dispositivo (la app)**: **RFC 8628** (*Device Authorization Grant*). La app pide un código, abre el navegador en
  `/conectar?codigo=XXXX-XXXX`; tú, con la sesión web, **escribes el código que enseña tu Esme** (el que llega puesto en
  el enlace no se da por bueno: puede ser de otro, §5.4 del RFC), ves lo que el equipo dice ser («dice llamarse
  «portátil» y ser Esme Dev 0.3.0 en Linux») junto a lo que ve el Faro (IP y hora, con aviso si el código se pidió desde
  otra red; si una IP es IPv4 y la otra IPv6, no se pueden comparar y se dice sin alarma) y pulsas «Seguir» y luego
  «Sí, conectar». Solo la sesión que escribió el código puede aprobarlo, y una edición, un sistema o una versión que
  Esme no conoce no se aceptan (la versión, semver con un pre-release de 20 caracteres como mucho, como las de la CI de
  Esme Dev). Del nombre se quitan los caracteres invisibles (bidi, anchura cero). La app sondea y recibe:
  - un **token de acceso** JWT EdDSA de 10 minutos (`iss`, `sub`, `aud: "esme"`, `sid`, `papel`, `plan`, `canales`,
    `iat`, `exp`, `jti`), verificable por cualquier servicio de Esme con `/.well-known/jwks.json`;
  - un **token de refresco** opaco que **rota en cada uso**; si alguien usa uno ya cambiado, se revoca la sesión entera
    (detección de reutilización, RFC 9700). Con 20 s de gracia (RFC 9700 §4.14.2): si la respuesta se perdió y la app
    reintenta con el viejo, recibe otro nuevo, y el que no le llegó queda descartado. Si ese aparece después, lo tenía
    otro, y la sesión se cierra igual.
  - Código de usuario: 8 letras de un alfabeto de 20 consonantes (`BCDFGHJKLMNPQRSTVWXZ`), con guion; caduca en 10
    min; intervalo de sondeo 5 s con `slow_down`.
- El Faro comprueba en cada petición que la sesión del token (`sid`) no está revocada: «Cerrar en todos» es inmediato
  en el Faro; otros servicios aceptan como mucho 10 minutos de retraso.

### 4.3 Lo que hacen todos (y aquí también)
- **Tu cuenta**: nombre, foto (la de Google/GitHub si la hay), idioma; correo cambiable verificando el nuevo.
- **Dispositivos y sesiones**: cada uno con sistema, edición, versión, IP aproximada y última vez; cerrar uno o todos.
- **Aviso de entrada nueva**: un correo cada vez que se conecta una Esme, y cuando se entra desde un navegador que esa
  cuenta no había usado. Lo nuevo se decide con lo que ve el Faro (una cookie que marca el navegador, o la misma red y
  el mismo navegador que una sesión de antes), nunca con lo que declara quien entra.
- **Actividad de seguridad**: lo que pasó en tu cuenta (entradas, passkeys, dispositivos, cambios).
- **Exportar tus datos** (JSON) y **borrar la cuenta** (en modo seguro; borra en cascada y deja en el registro solo el
  hecho, sin datos personales).
- **Avisos del producto**: casilla de consentimiento, apagada por defecto.

## 5. Versiones firmadas, canales y salida gradual

### 5.1 El manifiesto
```json
{"canal":"beta","emitido":"2026-10-31T12:00:00.000Z","ficheros":[{"nombre":"Esme-0.3.0-x86_64.AppImage",
 "sha512":"<base64>","sistema":"linux-x64","tamano":123}],"formato":"esme-version/1","llave":"<id>",
 "notas_sha256":"<hex>","producto":"esme","serie":7,"version":"0.3.0"}
```
- **JSON canónico**: claves ordenadas, sin espacios, UTF-8; números enteros. Se firma el texto canónico con Ed25519 y la
  firma va aparte (base64). `sha512` en base64, como lo escribe electron-builder en `latest*.yml`.
- `serie` crece en cada publicación de un canal; `llave` es la huella (los 16 primeros hex del SHA-256 de la clave
  pública en DER) para poder rotar.
- **Vectores compartidos**: `faro/test/vectores/manifiestos.json` los comprueban el Faro y la app (la misma firma
  tiene que valer en los dos).

### 5.2 Publicar
1. `node scripts/esme-versiones.mjs llaves` (una vez): crea la llave en `~/.config/esme-versiones/` (0600) y enseña la
   pública para `app/src/main/claves.ts` (`CLAVES_VERSIONES`) y para el Faro (`FARO_LLAVES_VERSIONES`).
2. `firmar --dir app/dist --producto esme --canal beta [--notas notas.md]`: la versión sale de `app/package.json` (o
   de `--version`). Solo entran los instaladores cuyo nombre lleva **esa** versión entera: «1.4.0» no recoge
   «1.4.00» ni «1.4.0-beta.1». Y solo los de **esa** edición: los de Esme Dev se llaman «Esme-Dev-…» (con cualquier puntuación delante o en
   medio cuentan igual: «Esme--Dev», «(Esme-Dev)»); si en la carpeta
   hay instaladores de la otra edición con la misma versión, no firma nada. El Faro y la app rechazan igualmente un
   manifiesto de una edición con ficheros de la otra. Calcula los sha512 y escribe `esme-version.json` (manifiesto,
   firma y notas).
3. `publicar --faro https://… --dir app/dist` (con `FARO_LLAVE_PUBLICAR` en el entorno, nunca como argumento; solo
   https salvo localhost). El Faro **comprueba la firma él también**, crea la versión, recibe cada fichero en
   streaming comprobando su sha512 y la deja «lista». Publicar otra vez lo mismo sigue donde se quedó (200,
   `nueva: false`): una subida cortada no obliga a firmar de nuevo.
4. En el panel (o `publicar --porcentaje 10`, y luego `salida --id … --porcentaje 50`): se abre la tirada al 10 %,
   50 %, 100 %. **Detener** y **retirar** son un botón (o `detener`/`retirar --id …`).
- **Ascender** beta → estable sin recompilar: se firma otro manifiesto con `canal: estable` sobre los mismos ficheros.
- Esme Dev se compila con `electron-builder -c electron-builder.dev.yml` (y en Actions con `edicion: esme-dev`) y sale a
  su propia carpeta, `app/dist-dev`: se firma con `firmar --dir app/dist-dev --producto esme-dev --canal dev`.

### 5.3 Qué versión ve cada instalación
`elegir(canal, instalacion)`: de la más nueva a la más vieja, la primera que esté `completa`, o que esté `saliendo` y
`cubo(instalacion, version) < porcentaje`, donde `cubo` = primeros 4 bytes del SHA-256 de `instalacion:version`
módulo 100. Así la misma instalación cae siempre del mismo lado y cada versión reparte de nuevo.

### 5.4 Cómo actualiza la app
1. `GET /v1/actualizaciones/:producto/:canal?sistema&version&instalacion` → `{manifiesto, firma, notas}` o 204.
2. La app **comprueba**: firma con una de `CLAVES_VERSIONES`; `producto` y `canal` los suyos; versión mayor que la
   actual (nunca hacia atrás); `serie` no menor que la última aceptada; hay fichero para su sistema.
3. electron-updater (proveedor `generic`) lee `/v1/feed/:producto/:canal/latest*.yml` (el Faro lo genera de la misma
   elección) con la cabecera de la instalación y el token; **antes de descargar**, la app exige que el `sha512` del yml
   sea el del manifiesto firmado. electron-updater comprueba el fichero contra ese sha512 al bajarlo. Y cada fichero del
   yml tiene que ser de su sistema (en macOS, de cualquiera de las dos arquitecturas), con el nombre escrito como lo
   escribe el Faro (`encodeURIComponent`) y, en macOS, con «arm64» en la dirección solo si es de Apple Silicon: el
   actualizador mira la ruta sin decodificar para elegir tipo y arquitectura. Si falta el tipo que instala, no se baja otro.
4. Descargada: «Reiniciar para actualizar». Nunca se reinicia sola con tareas del Taller en marcha.
5. **macOS**: electron-updater instala con Squirrel.Mac, que pide el `.zip` (por eso `mac.target` es `[dmg, zip]`) y
   solo acepta la nueva si va firmada con el mismo **Developer ID** que la que corre. Las versiones de Actions salen
   sin firmar (o ad hoc en Apple Silicon), así que al arrancar la app mira su firma con `codesign` (`firma-mac.ts`):
   sin Developer ID, no descarga nada y el botón pasa a «Descargar desde la web» (la página `/descargas` del Faro),
   diciendo por qué. Cuando haya firma y notarización (un Mac o CI con macOS y la cuenta de Apple del creador), se
   actualiza sola sin tocar nada más.

## 6. «Contar algo» y lo que el creador ve
- Desde la app (Ajustes › Cuenta): fallo, idea u otra cosa, con la versión, la edición y el sistema. Llega al **buzón**
  del panel (nueva, vista, resuelta). 20 por hora y persona; 8.000 caracteres.
- **Panel del creador**: personas (alta, última vez, papel, plan, estado, dispositivos), invitaciones (dan un papel de
  entrada), versiones por canal con la tirada, el buzón, el registro, las llaves de publicar y **las cifras**: cuentas,
  altas por día, activas a 1/7/30 días, instalaciones anónimas activas, reparto por versión, sistema y edición.

## 7. Seguridad (lista de comprobación)
- Secretos en reposo: solo SHA-256 (sesiones, refrescos, códigos, enlaces, invitaciones, llaves de publicar, códigos
  de dispositivo). Comparación en tiempo constante donde se compara.
- Peticiones con cookie que cambian algo: POST + comprobación de `Origin` (= `FARO_URL`) + SameSite=Lax.
- Cabeceras: CSP sin `unsafe-inline` (`default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`),
  HSTS en https, `X-Content-Type-Options`, `Referrer-Policy: no-referrer` (los enlaces con token no se escapan),
  `Cross-Origin-Opener-Policy: same-origin`, `Cache-Control: no-store` en lo de entrar y cuenta.
- Límites: envío de códigos (por correo 5/h, por IP 20/h), comprobación de códigos, sondeo de dispositivos, opiniones;
  `X-Forwarded-For` solo si `FARO_PROXY_CONFIABLE=1`.
- El creador nace por la línea de órdenes del servidor (`faro crear-creador --correo …`): no hay alta de creador por web.
- Ni tokens ni códigos en los registros. Correos de cuenta sin seguimiento.

## 8. Configuración del Faro
`FARO_URL` (origen público), `FARO_DATOS` (carpeta), `FARO_PUERTO` (8787), `FARO_NOMBRE`, `FARO_CORREO`
(`consola` | `smtp`), `FARO_SMTP_URL`, `FARO_REMITENTE`, `FARO_GOOGLE_ID/SECRETO`, `FARO_GITHUB_ID/SECRETO`,
`FARO_LLAVES_VERSIONES` (fichero con PEMs públicas), `FARO_ESTABLE_PUBLICO`, `FARO_PROXY_CONFIABLE`.

## 9. Después (no entra en esta fase)
Organizaciones y SSO de empresa (SAML/OIDC) para el plan Equipo · cobro por webhook · ficheros en R2/S3 con descargas
diferenciales (blockmap) · lista de revocación firmada de versiones · CAPTCHA (Turnstile) si hay abuso · la mente de
equipo y el relevo de sesiones verificando el JWT del Faro en vez de sus propios tokens · notarizar y firmar binarios.

## Anexo A. El contrato HTTP de la app con el Faro (JSON)

Errores de la API: estado HTTP + `{"error": "<codigo>", "mensaje": "<frase para personas>"}`. Los del flujo de
dispositivo siguen RFC 8628/6749: `{"error": "authorization_pending" | "slow_down" | "expired_token" |
"access_denied" | "invalid_grant" | "invalid_request"}` con 400.

**Pedir código** — `POST /v1/dispositivo/codigo`
```json
// pide
{"cliente": "esme-escritorio", "nombre": "portátil", "sistema": "linux-x64", "edicion": "esme-dev",
 "version": "0.3.0", "instalacion": "8c1f…"}
// recibe 200
{"device_code": "<43 car.>", "user_code": "BCDF-GHJK", "verification_uri": "https://faro/conectar",
 "verification_uri_complete": "https://faro/conectar?codigo=BCDF-GHJK", "expires_in": 600, "interval": 5}
```
**Sondear** — `POST /v1/dispositivo/token` `{"grant_type": "urn:ietf:params:oauth:grant-type:device_code",
"device_code": "…"}` → 200 `Tokens` o 400 con el error de RFC 8628. Si se aprobó pero la sesión del navegador que
lo aprobó se cerró antes de que Esme entrara, el `access_denied` lleva además `"motivo": "sesion-cerrada"` (no fue un
«no»: hay que volver a conectarla).

**Refrescar** — `POST /v1/token` `{"grant_type": "refresh_token", "refresh_token": "…"}` → 200 `Tokens` (el refresco
viejo deja de valer) o 400 `invalid_grant`.

```json
// Tokens
{"access_token": "<JWT>", "token_type": "Bearer", "expires_in": 600, "refresh_token": "<43 car.>",
 "usuario": Yo}
// Yo (también GET /v1/yo con Authorization: Bearer)
{"id": "u_…", "correo": "ana@x.com", "nombre": "Ana", "avatar": null, "papel": "probador", "plan": "gratis",
 "canales": [{"producto": "esme", "canal": "estable"}, {"producto": "esme", "canal": "beta"}],
 "sesion": "s_…"}
```
**Salir** — `POST /v1/salir` (Bearer) → 204; revoca la sesión del dispositivo.

**¿Hay versión?** — `GET /v1/actualizaciones/:producto/:canal?sistema=linux-x64&version=0.2.0&instalacion=8c1f…`
(Bearer opcional; obligatorio salvo en `esme/estable`) → 204 si estás al día, o 200:
```json
{"manifiesto": "<el texto canónico tal cual se firmó>", "firma": "<base64>", "notas": "<markdown>",
 "fichero": {"nombre": "Esme-0.3.0-x86_64.AppImage", "url": "https://faro/v1/feed/esme/beta/f/0.3.0/Esme-0.3.0-x86_64.AppImage"}}
```
403 `{"error": "canal_no_permitido"}` si tu papel no ve ese canal; 401 si hace falta cuenta.

**El feed de electron-updater** — base `https://faro/v1/feed/:producto/:canal/` con las cabeceras
`Authorization` (si hay cuenta) y `X-Esme-Instalacion`; sirve `latest.yml` (Windows), `latest-linux.yml`,
`latest-mac.yml` y los ficheros en `f/:version/:nombre`.

**Contar algo** — `POST /v1/opiniones` (Bearer)
`{"tipo": "fallo" | "idea" | "otro", "texto": "…", "version": "0.3.0", "edicion": "esme-dev", "sistema": "linux-x64"}`
→ 201 `{"id": "o_…"}`; 429 `{"error": "demasiadas"}`.

Sistemas: `linux-x64`, `linux-arm64`, `win-x64`, `mac-arm64`, `mac-x64`. Ediciones/productos: `esme`, `esme-dev`.
