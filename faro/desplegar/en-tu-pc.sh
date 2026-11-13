#!/usr/bin/env bash
# El Faro en tu propio PC, gratis y sin sudo, con una dirección https fija de Tailscale Funnel. Para probar Esme con tu
# equipo antes de tener servidor y dominio (spec 2026-10-31-esme-dev-y-faro, «la dirección mientras no hay dominio»).
#
#   faro/desplegar/en-tu-pc.sh            instala o actualiza, y arranca (se puede lanzar las veces que quieras)
#   faro/desplegar/en-tu-pc.sh estado     dice si está en marcha y en qué dirección
#   faro/desplegar/en-tu-pc.sh parar      para el Faro y su Tailscale (los datos se quedan)
#
# Qué deja (todo en tu usuario):
#   ~/.local/share/esme-faro/node        Node 24 LTS de nodejs.org, comprobado contra la huella fijada en desplegar.sh
#   ~/.local/share/esme-faro/app         el Faro
#   ~/.local/share/esme-faro/datos       la base, el secreto y las llaves (0700)
#   ~/.local/share/esme-faro/tailscale   un Tailscale propio en modo usuario (sin tocar el del sistema, si lo hay):
#                                        es una máquina más en tu red de Tailscale, llamada «esme-faro». La dirección
#                                        es https://esme-faro.<tu-red>.ts.net y es del NOMBRE, no del PC: cuando el Faro
#                                        se mude a un servidor, ese servidor se llama igual y las passkeys siguen valiendo.
#   ~/.config/esme-faro/faro.env         la configuración (0600). La primera vez, con el correo a la consola.
#   ~/.local/share/esme-faro/bin/esme-faro   la línea de órdenes:  esme-faro crear-creador --correo tú@…
#   ~/.local/share/esme-faro/copias      la copia de cada noche, comprobada (desplegar/copia-noche.sh: 14 diarias, 8
#                                        semanales y los instaladores una sola vez)
#   servicios de systemd de tu usuario: esme-faro.service, esme-faro-tailscale.service y esme-faro-copia.timer
#
# Dos pasos los das tú, en el navegador, la primera vez (el script se para y te da el enlace): entrar en tu cuenta de
# Tailscale y permitir Funnel en tu red. Ninguno cuesta dinero.
set -euo pipefail

PUERTO="${ESME_FARO_PUERTO:-8787}"
NOMBRE_NODO="${ESME_FARO_NODO:-esme-faro}"
BASE="${XDG_DATA_HOME:-$HOME/.local/share}/esme-faro"
CONF="${XDG_CONFIG_HOME:-$HOME/.config}/esme-faro"
UNIDADES="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
FARO="$(cd "$(dirname "$0")/.." && pwd)"
SOCK="$BASE/tailscale/tailscaled.sock"
dice() { printf '· %s\n' "$*"; }
falla() { printf 'No se pudo: %s\n' "$*" >&2; exit 1; }
[ "$(id -u)" != 0 ] || falla "lánzalo con tu usuario, no como root: el Faro de prueba vive en tu usuario."
command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1 \
  || falla "hace falta systemd de usuario (systemctl --user). ¿Estás en una sesión gráfica o por ssh con tu usuario?"

TS() { "$BASE/tailscale/tailscale" --socket="$SOCK" "$@"; }
direccion() { TS status --json 2>/dev/null | "$BASE/node/bin/node" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const n=JSON.parse(s).Self?.DNSName||"";process.stdout.write(n.replace(/\.$/,""))})'; }

case "${1:-instalar}" in
  estado)
    systemctl --user --no-pager status esme-faro.service esme-faro-tailscale.service 2>/dev/null | grep -E '●|Active:' || true
    [ -S "$SOCK" ] && { d="$(direccion)"; [ -n "$d" ] && echo "Dirección: https://$d"; } ; exit 0 ;;
  parar)
    systemctl --user disable --now esme-faro.service esme-faro-tailscale.service esme-faro-copia.timer 2>/dev/null || true
    dice "parado. Los datos siguen en $BASE/datos y la configuración en $CONF."; exit 0 ;;
  instalar) ;;
  *) echo "uso: en-tu-pc.sh [instalar|estado|parar]" >&2; exit 2 ;;
esac

install -d -m 700 "$BASE" "$BASE/datos" "$BASE/tailscale" "$BASE/tailscale/estado" "$CONF" "$BASE/bin"
install -d -m 755 "$UNIDADES"
TMP="$(mktemp -d "$BASE/.subida.XXXXXX")"; trap 'rm -rf "$TMP"' EXIT
case "$(uname -m)" in x86_64) ARQ=x64; TARQ=amd64 ;; aarch64) ARQ=arm64; TARQ=arm64 ;; *) falla "arquitectura $(uname -m) no soportada" ;; esac

# Node: la misma versión y la misma huella que el servidor (una sola fuente: desplegar.sh).
NODE_VERSION="$(sed -n 's/^NODE_VERSION=//p' "$FARO/desplegar/desplegar.sh")"
SHA="$(sed -n "s/^NODE_SHA_$( [ $ARQ = x64 ] && echo X64 || echo ARM64 )=//p" "$FARO/desplegar/desplegar.sh")"
[ -n "$NODE_VERSION" ] && [ -n "$SHA" ] || falla "no encuentro la versión de Node en desplegar.sh"
if [ "$("$BASE/node/bin/node" --version 2>/dev/null)" != "v$NODE_VERSION" ]; then
  dice "bajando Node $NODE_VERSION de nodejs.org"
  TAR="node-v$NODE_VERSION-linux-$ARQ.tar.xz"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/$TAR" -o "$TMP/$TAR"
  echo "$SHA  $TMP/$TAR" | sha256sum -c --quiet - || falla "la huella de Node no coincide: no se instala"
  rm -rf "$BASE/node.nuevo" && mkdir "$BASE/node.nuevo" && tar -C "$BASE/node.nuevo" --strip-components=1 -xJf "$TMP/$TAR"
  rm -rf "$BASE/node" && mv "$BASE/node.nuevo" "$BASE/node"
fi
NODE="$BASE/node/bin/node"

# El Faro: se prepara al lado y se cambia de golpe (si npm falla, sigue el de antes).
dice "preparando el Faro"
rm -rf "$BASE/app.nuevo" && mkdir "$BASE/app.nuevo"
tar -C "$FARO" -cf - package.json package-lock.json src desplegar/copia-noche.sh desplegar/poner-correo.sh | tar -C "$BASE/app.nuevo" -xf -
(cd "$BASE/app.nuevo" && PATH="$BASE/node/bin:$PATH" npm ci --omit=dev --ignore-scripts --no-audit --no-fund --update-notifier=false --loglevel=error)
rm -rf "$BASE/app.viejo"; [ -d "$BASE/app" ] && mv "$BASE/app" "$BASE/app.viejo"; mv "$BASE/app.nuevo" "$BASE/app"; rm -rf "$BASE/app.viejo"

# Tailscale propio, en modo usuario: el del sistema (si lo hay) solo presta sus programas; si no hay, se baja el de
# tailscale.com y se comprueba contra la huella que publica tailscale.com por https.
if [ ! -x "$BASE/tailscale/tailscaled" ]; then
  SIS_D="$(command -v tailscaled || true)"; [ -z "$SIS_D" ] && [ -x /usr/sbin/tailscaled ] && SIS_D=/usr/sbin/tailscaled
  SIS_C="$(command -v tailscale || true)"
  if [ -n "$SIS_D" ] && [ -n "$SIS_C" ]; then
    ln -sf "$SIS_D" "$BASE/tailscale/tailscaled"; ln -sf "$SIS_C" "$BASE/tailscale/tailscale"
  else
    dice "bajando Tailscale de tailscale.com"
    TGZ="$(curl -fsSL 'https://pkgs.tailscale.com/stable/?mode=json' | "$NODE" -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(JSON.parse(s).Tarballs?.['$TARQ']||''))")"
    [[ "$TGZ" =~ ^tailscale_[0-9.]+_${TARQ}\.tgz$ ]] || falla "no sé qué versión de Tailscale bajar (respuesta rara de pkgs.tailscale.com)"
    curl -fsSL "https://pkgs.tailscale.com/stable/$TGZ" -o "$TMP/$TGZ"
    echo "$(curl -fsSL "https://pkgs.tailscale.com/stable/$TGZ.sha256" | tr -d ' \n')  $TMP/$TGZ" | sha256sum -c --quiet - || falla "la huella de Tailscale no coincide"
    tar -C "$TMP" -xzf "$TMP/$TGZ"
    install -m 755 "$TMP/${TGZ%.tgz}/tailscaled" "$TMP/${TGZ%.tgz}/tailscale" "$BASE/tailscale/"
  fi
fi

cat > "$UNIDADES/esme-faro-tailscale.service" <<EOF
[Unit]
Description=Tailscale propio del Faro de Esme (modo usuario, nodo $NOMBRE_NODO)
[Service]
ExecStart=$BASE/tailscale/tailscaled --tun=userspace-networking --socket=$SOCK --statedir=$BASE/tailscale/estado --port=0
Restart=on-failure
UMask=0077
[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload
systemctl --user enable --now esme-faro-tailscale.service
for _ in $(seq 50); do [ -S "$SOCK" ] && break; sleep 0.2; done
# Recién arrancado, tailscaled tarda unos segundos en saber si ya tiene sesión (también con un estado traído de otra
# máquina, al mudar el Faro): mientras tanto `status` falla y parecería que hay que entrar otra vez.
estado_ts() { TS status --json 2>/dev/null | "$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).BackendState||"")}catch{}})' || true; }
for _ in $(seq 40); do case "$(estado_ts)" in ""|NoState|Starting) sleep 0.25 ;; *) break ;; esac; done
[ -S "$SOCK" ] || falla "el Tailscale propio no arrancó: journalctl --user -u esme-faro-tailscale"

if ! TS status >/dev/null 2>&1; then
  dice "entra en tu cuenta de Tailscale con el enlace que sale ahora (gratis; si no tienes cuenta, se crea ahí mismo)."
  dice "este paso espera hasta que entres (como mucho 15 minutos)."
  TS up --hostname="$NOMBRE_NODO" --timeout=15m || falla "no se entró en Tailscale a tiempo. Lánzalo otra vez cuando quieras."
fi
DIR="$(direccion)"
[[ "$DIR" =~ ^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$ ]] || falla "Tailscale no da una dirección .ts.net todavía («$DIR»). Mira https://login.tailscale.com/admin/dns: hacen falta MagicDNS y los certificados HTTPS."
URL="https://$DIR"
[ "${DIR%%.*}" = "$NOMBRE_NODO" ] || dice "OJO: Tailscale llamó a esta máquina «${DIR%%.*}» (ya había una «$NOMBRE_NODO» en tu red). Bórrala en https://login.tailscale.com/admin/machines si es vieja y lánzalo otra vez."

# La configuración: la primera vez se escribe; después solo se avisa si la dirección cambió (cambiarla rehace las passkeys).
if [ ! -f "$CONF/faro.env" ]; then
  umask 077
  cat > "$CONF/faro.env" <<EOF
# El Faro de prueba en tu PC (en-tu-pc.sh). Los demás valores, en faro/desplegar/faro.env.ejemplo.
FARO_URL=$URL
FARO_NOMBRE=Esme
# El correo sale en el registro (journalctl --user -u esme-faro): vale para probar con tu equipo y avisa al arrancar.
# Para mandarlo de verdad: FARO_CORREO=smtp, con FARO_SMTP_URL y FARO_REMITENTE.
FARO_CORREO=consola
FARO_ESTABLE_PUBLICO=1
FARO_CUENTA_OBLIGATORIA=0
EOF
  dice "configuración nueva en $CONF/faro.env"
elif ! grep -qx "FARO_URL=$URL" "$CONF/faro.env"; then
  dice "OJO: $CONF/faro.env tiene otra FARO_URL; la dirección de ahora es $URL. No la cambio: cámbiala tú si es lo que quieres (las passkeys hechas con la otra dejarán de valer)."
fi

cat > "$UNIDADES/esme-faro.service" <<EOF
[Unit]
Description=El Faro de Esme (cuentas y versiones), de prueba en este PC
After=esme-faro-tailscale.service
[Service]
EnvironmentFile=$CONF/faro.env
Environment=FARO_DATOS=$BASE/datos FARO_PUERTO=$PUERTO FARO_HOST=127.0.0.1 FARO_PROXY_CONFIABLE=1 NODE_ENV=production
ExecStart=$NODE --disable-warning=ExperimentalWarning $BASE/app/src/cli.ts iniciar
Restart=on-failure
UMask=0077
NoNewPrivileges=yes
[Install]
WantedBy=default.target
EOF
cat > "$BASE/bin/esme-faro" <<EOF
#!/usr/bin/env bash
# La línea de órdenes del Faro de este PC, con su configuración (esme-faro ayuda). faro.env se lee como lo lee systemd,
# línea a línea y sin ejecutar nada (un «Esme <hola@…>» en bash sería una redirección). Con FARO_ENV se lee ese otro
# fichero en su lugar: poner-correo.sh prueba así el correo nuevo antes de tocar faro.env.
set -euo pipefail
ENV_FARO="\${FARO_ENV:-$CONF/faro.env}"
# La lectura va por una sustitución de procesos, cuyo fallo no para el script: sin esto, un fichero que no se puede
# leer daría una configuración vacía, y la orden correría con la de serie sin decir nada.
[ -r "\$ENV_FARO" ] || { printf 'esme-faro: no puedo leer la configuración en %s.\n' "\$ENV_FARO" >&2; exit 1; }
mapfile -t VARS < <(grep -E '^[A-Z][A-Z0-9_]*=' "\$ENV_FARO" | sed -E "s/^([A-Z0-9_]+)=[\"'](.*)[\"']\$/\\1=\\2/")
# Cada VAR es «NOMBRE=valor», y export lo pone tal cual (shellcheck cree que se quería exportar la variable VAR).
# shellcheck disable=SC2163
for VAR in "\${VARS[@]}"; do export "\$VAR"; done
export FARO_DATOS="$BASE/datos" FARO_PUERTO="$PUERTO" FARO_PROXY_CONFIABLE=1
exec "$NODE" --disable-warning=ExperimentalWarning "$BASE/app/src/cli.ts" "\$@"
EOF
chmod 700 "$BASE/bin/esme-faro"
systemctl --user daemon-reload
systemctl --user enable esme-faro.service >/dev/null
systemctl --user restart esme-faro.service
for _ in $(seq 50); do curl -fsS "http://127.0.0.1:$PUERTO/v1/faro" >/dev/null 2>&1 && break; sleep 0.2; done
curl -fsS "http://127.0.0.1:$PUERTO/v1/faro" >/dev/null || falla "el Faro no responde: journalctl --user -u esme-faro -n 50"

# La copia de cada noche, con el Faro en marcha y comprobada: la misma de desplegar.sh (desplegar/copia-noche.sh), en la
# carpeta del Faro. Guarda de errores y de borrados, no de perder el disco: para eso, llévate copias/ a otra máquina.
install -d -m 700 "$BASE/copias"
cat > "$UNIDADES/esme-faro-copia.service" <<EOF
[Unit]
Description=Copia de seguridad del Faro de Esme
After=esme-faro.service
[Service]
Type=oneshot
Environment=ESME_COPIAS=$BASE/copias FARO_DATOS=$BASE/datos ESME_FARO=$BASE/bin/esme-faro
ExecStart=/bin/bash $BASE/app/desplegar/copia-noche.sh
UMask=0077
Nice=10
IOSchedulingClass=idle
EOF
cat > "$UNIDADES/esme-faro-copia.timer" <<EOF
[Unit]
Description=Copia de seguridad del Faro de Esme, cada noche
[Timer]
OnCalendar=*-*-* 03:30:00
RandomizedDelaySec=20m
Persistent=true
[Install]
WantedBy=timers.target
EOF
systemctl --user daemon-reload
systemctl --user enable --now esme-faro-copia.timer >/dev/null

# Funnel: la dirección .ts.net abierta a internet, con su certificado. La primera vez, Tailscale pide permitirlo.
# (La salida va a una variable y no a un `| grep -q`: con pipefail, si grep acaba antes, la tubería sale con 141.)
funnel="$(TS funnel status 2>/dev/null || true)"
if [[ "$funnel" != *"127.0.0.1:$PUERTO"* ]]; then
  dice "abriendo $URL a internet con Funnel. Si sale un enlace, ábrelo y permite Funnel en tu red (es gratis)."
  TS funnel --bg "$PUERTO" || falla "Funnel no quedó abierto. Lánzalo otra vez cuando lo hayas permitido."
fi

# Que el Faro siga vivo aunque cierres la sesión (si tu sistema te deja; si no, arranca al entrar).
loginctl enable-linger "$USER" 2>/dev/null || dice "el Faro arrancará cuando entres en tu sesión (loginctl enable-linger no está permitido aquí)."

for _ in $(seq 30); do curl -fsS -m 5 "$URL/v1/faro" >/dev/null 2>&1 && break; sleep 2; done
if curl -fsS -m 10 "$URL/v1/faro" >/dev/null 2>&1; then dice "el Faro responde en $URL"; else dice "el Faro está en marcha, pero $URL aún no responde desde aquí (el primer certificado tarda un minuto). Prueba: curl $URL/v1/faro"; fi
cat <<EOF

Listo. Lo que queda:
  1. Hazte creador (una vez):   $BASE/bin/esme-faro crear-creador --correo tú@ejemplo.com
  2. En Esme: Ajustes › Cuenta › dirección del Faro: $URL
  3. Los códigos para entrar salen aquí:   journalctl --user -u esme-faro -f
EOF
