#!/usr/bin/env bash
# Monta (o actualiza) el Faro en un servidor Linux por SSH, sin Docker: systemd + Caddy, como la mente de equipo.
#
#   faro/desplegar/desplegar.sh ubuntu@servidor --env faro.env [--llave ~/.ssh/id_ed25519_esme] [--puerto 8787]
#
# Qué deja en el servidor:
#   /opt/esme-faro/node          Node 24 LTS, descargado de nodejs.org y comprobado contra su huella (fijada aquí)
#   /opt/esme-faro/app           el Faro (de root: el servicio no puede cambiar su propio código)
#   /srv/esme-faro               los datos (base, secreto, instaladores), 0700, del usuario esme-faro
#   /etc/esme-faro/faro.env      la configuración (0640 root:esme-faro); solo se sube si pasas --env
#   esme-faro.service            arranca solo, reinicia si cae, escucha SOLO en 127.0.0.1, con el sistema cerrado
#   esme-faro-copia.timer        una copia comprobada cada noche en /var/backups/esme-faro: 14 diarias y 8 semanales,
#                                y los instaladores una sola vez (desplegar/copia-noche.sh)
#   /usr/local/bin/esme-faro     la línea de órdenes:  sudo -u esme-faro esme-faro crear-creador --correo tú@…
#   Caddy: <dominio> → 127.0.0.1:<puerto>, en un fichero propio importado una vez
#
# Antes de tocar nada, el código nuevo (con el Node nuevo, si cambia) comprueba la configuración y Caddy la puerta
# nueva: si algo no vale, el Faro que está en marcha sigue como estaba. Si el Faro nuevo no responde, o Caddy no toma
# la puerta al ponerla, vuelven el Node, el código, la configuración, el servicio y la puerta de antes.
#
# Es idempotente: lanzarlo otra vez actualiza el código; los datos no se tocan.
set -euo pipefail

NODE_VERSION=24.22.2
NODE_SHA_X64=48cc0e21e048790e54c0cf5749c2725005313d652651c40b7a21feb9697aaf75
NODE_SHA_ARM64=eb187837a2230d4047161ac0be008584e16b46f726e9c9490ee35dc6b17d9ba8

DESTINO="${1:?uso: desplegar.sh usuario@servidor [--env faro.env] [--llave fichero] [--puerto 8787]}"; shift
ENV_LOCAL=""; LLAVE=""; PUERTO=8787
while [ $# -gt 0 ]; do
  case "$1" in
    --env) ENV_LOCAL="$2"; shift 2 ;;
    --llave) LLAVE="$2"; shift 2 ;;
    --puerto) PUERTO="$2"; shift 2 ;;
    *) echo "opción desconocida: $1" >&2; exit 2 ;;
  esac
done
[[ "$PUERTO" =~ ^[0-9]+$ ]] || { echo "--puerto tiene que ser un número" >&2; exit 2; }
SSH=(ssh -o ConnectTimeout=10); [ -n "$LLAVE" ] && SSH+=(-i "$LLAVE")
FARO="$(cd "$(dirname "$0")/.." && pwd)"

if [ -n "$ENV_LOCAL" ]; then
  [ -f "$ENV_LOCAL" ] || { echo "no existe $ENV_LOCAL" >&2; exit 1; }
  # La dirección pública manda: de ella sale el dominio de Caddy y el de las passkeys.
  URL="$(grep -E '^FARO_URL=' "$ENV_LOCAL" | tail -1 | cut -d= -f2- | tr -d '"'"'"' ')"
  [[ "$URL" =~ ^https://[a-z0-9.-]+$ ]] || { echo "FARO_URL tiene que ser https://dominio (sin ruta): «$URL»" >&2; exit 1; }
fi

echo "· comprobando el servidor"
"${SSH[@]}" "$DESTINO" 'sudo -n true' || { echo "hace falta sudo sin contraseña en el servidor" >&2; exit 1; }

echo "· subiendo el Faro"
PAQ="$(mktemp -d)"; trap 'rm -rf "$PAQ"' EXIT
tar -C "$FARO" -czf "$PAQ/faro.tar.gz" package.json package-lock.json src desplegar/copia-noche.sh
"${SSH[@]}" "$DESTINO" 'rm -rf /tmp/esme-faro-subida && mkdir -m 700 /tmp/esme-faro-subida && cat > /tmp/esme-faro-subida/faro.tar.gz' < "$PAQ/faro.tar.gz"
if [ -n "$ENV_LOCAL" ]; then
  # La configuración lleva secretos: viaja por la entrada de ssh, nunca en la línea de órdenes.
  "${SSH[@]}" "$DESTINO" 'cat > /tmp/esme-faro-subida/faro.env && chmod 600 /tmp/esme-faro-subida/faro.env' < "$ENV_LOCAL"
fi

echo "· instalando en el servidor"
"${SSH[@]}" "$DESTINO" "NODE_VERSION='$NODE_VERSION' NODE_SHA_X64='$NODE_SHA_X64' NODE_SHA_ARM64='$NODE_SHA_ARM64' PUERTO='$PUERTO' bash -s" <<'REMOTO'
set -euo pipefail
SUBIDA=/tmp/esme-faro-subida
# Lo que se prepara al lado se borra al salir, salga bien o mal, desde el primer paso que puede fallar: lo subido (la
# configuración lleva secretos), el Node y el código nuevos que no llegaron a ponerse, los temporales de Caddy y la
# configuración de antes (lleva secretos).
ANTES=""
limpiar() {
  sudo rm -rf /opt/esme-faro/node.nuevo /opt/esme-faro/app.nuevo || true
  sudo rm -f /etc/caddy/.esme-faro.* 2>/dev/null || true
  [ -z "$ANTES" ] || sudo rm -rf "$ANTES" || true
  rm -rf "$SUBIDA" || true
}
trap limpiar EXIT

id esme-faro >/dev/null 2>&1 || sudo useradd --system --home /srv/esme-faro --shell /usr/sbin/nologin esme-faro
sudo install -d -m 755 /opt/esme-faro
sudo install -d -m 700 -o esme-faro -g esme-faro /srv/esme-faro
sudo install -d -m 750 -o root -g esme-faro /etc/esme-faro
sudo install -d -m 700 -o esme-faro -g esme-faro /var/backups/esme-faro

# Node: el de nodejs.org, comprobado contra la huella que viaja en este script (no contra una que baja con él). Si
# cambia de versión, el nuevo se prepara al lado (node.nuevo) y las comprobaciones corren con él; se pone junto con el
# código, cuando han pasado, y si luego hay que volver atrás vuelve también el de antes.
case "$(uname -m)" in
  x86_64) ARQ=x64; SHA="$NODE_SHA_X64" ;;
  aarch64) ARQ=arm64; SHA="$NODE_SHA_ARM64" ;;
  *) echo "arquitectura no soportada: $(uname -m)" >&2; exit 1 ;;
esac
NODE=/opt/esme-faro/node/bin/node   # el que usan el servicio y la línea de órdenes
NODE_BIN=/opt/esme-faro/node/bin    # el de las comprobaciones: el nuevo, si lo hay
if [ "$("$NODE" --version 2>/dev/null)" != "v$NODE_VERSION" ]; then
  TAR="node-v$NODE_VERSION-linux-$ARQ.tar.xz"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/$TAR" -o "$SUBIDA/$TAR"
  echo "$SHA  $SUBIDA/$TAR" | sha256sum -c --quiet -
  sudo rm -rf /opt/esme-faro/node.nuevo && sudo mkdir /opt/esme-faro/node.nuevo
  sudo tar -C /opt/esme-faro/node.nuevo --strip-components=1 -xJf "$SUBIDA/$TAR"
  NODE_BIN=/opt/esme-faro/node.nuevo/bin
fi

# El código nuevo se prepara al lado: si npm falla, o si no acepta la configuración, sigue el de antes.
sudo rm -rf /opt/esme-faro/app.nuevo && sudo mkdir /opt/esme-faro/app.nuevo
sudo tar -C /opt/esme-faro/app.nuevo -xzf "$SUBIDA/faro.tar.gz"
(cd /opt/esme-faro/app.nuevo && sudo env PATH="$NODE_BIN:$PATH" npm ci --omit=dev --ignore-scripts --no-audit --no-fund --update-notifier=false --loglevel=error)
sudo chown -R root:root /opt/esme-faro/app.nuevo && sudo chmod -R go-w /opt/esme-faro/app.nuevo

# La configuración que va a valer: la subida, o la que ya hay. /etc/esme-faro es 0750 root:esme-faro, así que se mira
# con sudo (sin él, quien despliega no ve el fichero y una segunda vez sin --env diría que falta).
ENV_NUEVO=/etc/esme-faro/faro.env
[ -f "$SUBIDA/faro.env" ] && ENV_NUEVO="$SUBIDA/faro.env"
sudo test -f "$ENV_NUEVO" || { echo "falta la configuración: vuelve a lanzar con --env faro.env" >&2; exit 1; }
DOMINIO="$(sudo sed -n 's/^FARO_URL=["'"'"']\{0,1\}https:\/\/\([a-z0-9.-]*\).*/\1/p' "$ENV_NUEVO" | tail -1)"
[ -n "$DOMINIO" ] || { echo "FARO_URL tiene que ser https://dominio (en $ENV_NUEVO)" >&2; exit 1; }

# Antes de tocar nada, el código nuevo lee esa configuración como la leerá el servicio: con systemd (EnvironmentFile,
# con sus comillas) y el mismo Environment. Si no la acepta, el Faro que está en marcha sigue como estaba. Con
# --solo-config no abre la base: el código nuevo no puede cambiarla mientras el de antes sigue sirviendo.
ENTORNO="FARO_DATOS=/srv/esme-faro FARO_PUERTO=$PUERTO FARO_HOST=127.0.0.1 FARO_PROXY_CONFIABLE=1 NODE_ENV=production"
if ! COMPROBADA="$(sudo systemd-run --quiet --collect --pipe --wait -p User=esme-faro -p Group=esme-faro \
    -p "EnvironmentFile=$ENV_NUEVO" -p "Environment=$ENTORNO" \
    "$NODE_BIN/node" --disable-warning=ExperimentalWarning /opt/esme-faro/app.nuevo/src/cli.ts comprobar --solo-config 2>&1)"; then
  printf '%s\n' "$COMPROBADA" >&2
  echo "El Faro sigue como estaba: no se ha tocado nada." >&2
  exit 1
fi

# Caddy: la puerta va en un fichero propio, importado una vez desde el Caddyfile. También se comprueba antes de tocar
# nada, con un Caddyfile de prueba en la misma carpeta (los import relativos se leen igual) que importa la puerta nueva.
# Sin `log`: la puerta no escribe registro de acceso, porque algunas direcciones llevan tokens (el enlace para entrar,
# las invitaciones, el código de conectar una Esme). Si un día lo lleva, con el mismo filtro que el Caddyfile de
# Docker. Y con handle_errors: si el Faro no responde (al reiniciarlo, por ejemplo), Caddy contesta él y el fallo no
# llega a su registro general, que lo apuntaría con la dirección entera.
PUERTA=/etc/caddy/esme-faro.caddy
CADDY=""
if command -v caddy >/dev/null && sudo test -f /etc/caddy/Caddyfile; then CADDY=1; fi
# El Caddyfile de ahora importando $1 en lugar de la puerta: una sola vez, y al final si aún no la importaba.
caddyfile_con() {
  sudo awk -v puerta="$PUERTA" -v otra="$1" '
    { l = $0; gsub(/^[ \t]+|[ \t]+$/, "", l); n = split(l, w, /[ \t]+/)
      if (n == 2 && w[1] == "import" && w[2] == puerta) { if (!hay) print "import " otra; hay = 1; next }
      print }
    END { if (!hay) print "import " otra }' /etc/caddy/Caddyfile
}
if [ -n "$CADDY" ]; then
  printf '%s {\n\tencode zstd gzip\n\treverse_proxy 127.0.0.1:%s {\n\t\tflush_interval -1\n\t\ttransport http {\n\t\t\tread_timeout 30m\n\t\t\twrite_timeout 30m\n\t\t}\n\t}\n\thandle_errors {\n\t\trespond "El Faro no responde ahora mismo. Vuelve a intentarlo en un momento." {err.status_code}\n\t}\n}\n' "$DOMINIO" "$PUERTO" \
    | sudo tee /etc/caddy/.esme-faro.caddy.nueva >/dev/null
  caddyfile_con /etc/caddy/.esme-faro.caddy.nueva | sudo tee /etc/caddy/.esme-faro.Caddyfile.prueba >/dev/null
  if ! VALIDA="$(sudo caddy validate --config /etc/caddy/.esme-faro.Caddyfile.prueba --adapter caddyfile 2>&1)"; then
    echo "Caddy no aceptaría la puerta de $DOMINIO. El Faro y Caddy siguen como estaban: no se ha tocado nada." >&2
    printf '%s\n' "$VALIDA" | grep -v '^{' | tail -n 3 >&2 || true
    exit 1
  fi
fi

# Ahora sí: lo de antes se guarda (el código en app.antes y, si cambia, el Node en node.antes; la configuración, el
# servicio y la línea de órdenes en una carpeta solo de root que se borra al acabar), y se pone lo nuevo.
ANTES="$(sudo mktemp -d /etc/esme-faro/.antes.XXXXXX)"
for f in /etc/esme-faro/faro.env /etc/systemd/system/esme-faro.service /usr/local/bin/esme-faro; do
  if sudo test -f "$f"; then sudo cp -p "$f" "$ANTES/${f##*/}"; fi
done
sudo rm -rf /opt/esme-faro/app.antes /opt/esme-faro/node.antes && { [ ! -d /opt/esme-faro/app ] || sudo mv /opt/esme-faro/app /opt/esme-faro/app.antes; }
sudo mv /opt/esme-faro/app.nuevo /opt/esme-faro/app
if [ -d /opt/esme-faro/node.nuevo ]; then
  { [ ! -d /opt/esme-faro/node ] || sudo mv /opt/esme-faro/node /opt/esme-faro/node.antes; }
  sudo mv /opt/esme-faro/node.nuevo /opt/esme-faro/node
fi
if [ "$ENV_NUEVO" != /etc/esme-faro/faro.env ]; then sudo install -m 640 -o root -g esme-faro "$ENV_NUEVO" /etc/esme-faro/faro.env; fi
sudo chown -R root:root /opt/esme-faro && sudo chmod -R go-w /opt/esme-faro

# La línea de órdenes, con la misma configuración que el servicio (cada línea NOMBRE=valor, tal cual: sin shell).
# faro.env lleva secretos (la contraseña del SMTP, los de Google y GitHub): van por el entorno, que solo ve este
# usuario, y nunca como argumentos de una orden, que cualquier usuario del servidor lee en /proc/<pid>/cmdline.
# export es de bash: no lanza ningún proceso, así que los valores no salen de aquí.
sudo tee /usr/local/bin/esme-faro >/dev/null <<WRAP
#!/usr/bin/env bash
set -euo pipefail
mapfile -t VARS < <(grep -E '^[A-Z][A-Z0-9_]*=' /etc/esme-faro/faro.env | sed -E "s/^([A-Z0-9_]+)=[\"'](.*)[\"']\$/\\1=\\2/")
for VAR in "\${VARS[@]}"; do export "\$VAR"; done
export FARO_DATOS=/srv/esme-faro FARO_PUERTO=$PUERTO FARO_PROXY_CONFIABLE=1
exec $NODE --disable-warning=ExperimentalWarning /opt/esme-faro/app/src/cli.ts "\$@"
WRAP
sudo chmod 755 /usr/local/bin/esme-faro

sudo tee /etc/systemd/system/esme-faro.service >/dev/null <<UNIT
[Unit]
Description=Esme: el Faro (cuentas, dispositivos y versiones)
After=network-online.target
Wants=network-online.target

[Service]
User=esme-faro
Group=esme-faro
EnvironmentFile=/etc/esme-faro/faro.env
Environment=FARO_DATOS=/srv/esme-faro FARO_PUERTO=$PUERTO FARO_HOST=127.0.0.1 FARO_PROXY_CONFIABLE=1 NODE_ENV=production
ExecStart=$NODE --disable-warning=ExperimentalWarning /opt/esme-faro/app/src/cli.ts iniciar
Restart=on-failure
RestartSec=3
TimeoutStopSec=15
UMask=0077
MemoryMax=768M
TasksMax=256
NoNewPrivileges=true
CapabilityBoundingSet=
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/srv/esme-faro
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
ProtectHostname=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=true
RestrictRealtime=true
RestrictSUIDSGID=true
LockPersonality=true
RemoveIPC=true
ProtectProc=invisible
SystemCallArchitectures=native
SystemCallFilter=@system-service

[Install]
WantedBy=multi-user.target
UNIT

# La copia de cada noche: se hace con el Faro en marcha y se comprueba. Qué guarda y cuántas: desplegar/copia-noche.sh.
sudo tee /etc/systemd/system/esme-faro-copia.service >/dev/null <<UNIT
[Unit]
Description=Esme: copia de seguridad del Faro
After=esme-faro.service

[Service]
Type=oneshot
User=esme-faro
Group=esme-faro
UMask=0077
ExecStart=/bin/bash /opt/esme-faro/app/desplegar/copia-noche.sh
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/srv/esme-faro /var/backups/esme-faro
PrivateTmp=true
UNIT
sudo tee /etc/systemd/system/esme-faro-copia.timer >/dev/null <<UNIT
[Unit]
Description=Esme: copia de seguridad del Faro cada noche

[Timer]
OnCalendar=*-*-* 03:30:00
RandomizedDelaySec=20m
Persistent=true

[Install]
WantedBy=timers.target
UNIT

sudo systemctl daemon-reload
sudo systemctl enable --now esme-faro-copia.timer >/dev/null

# ¿Responde el Faro en ese puerto (el de este despliegue, si no se dice otro)?
responde() { curl -fs "http://127.0.0.1:${1:-$PUERTO}/salud" >/dev/null; }
esperar() { for i in $(seq 1 30); do responde "$@" && return 0; sleep 1; done; responde "$@"; }
# Vuelven el Node, el código, la configuración, el servicio y la línea de órdenes de antes, y se dice si el Faro de
# antes responde.
volver_atras() {
  if ! sudo test -d /opt/esme-faro/app.antes; then
    echo "No había un Faro de antes al que volver: se queda el nuevo." >&2
    return 0
  fi
  sudo rm -rf /opt/esme-faro/app && sudo mv /opt/esme-faro/app.antes /opt/esme-faro/app
  # La unidad de antes apunta a la misma ruta de Node: sin esto, el Faro de antes arrancaría con el Node nuevo.
  if [ -d /opt/esme-faro/node.antes ]; then sudo rm -rf /opt/esme-faro/node && sudo mv /opt/esme-faro/node.antes /opt/esme-faro/node; fi
  if sudo test -f "$ANTES/faro.env"; then sudo cp -p "$ANTES/faro.env" /etc/esme-faro/faro.env; fi
  if sudo test -f "$ANTES/esme-faro.service"; then sudo cp -p "$ANTES/esme-faro.service" /etc/systemd/system/esme-faro.service; fi
  if sudo test -f "$ANTES/esme-faro"; then sudo cp -p "$ANTES/esme-faro" /usr/local/bin/esme-faro; fi
  # El Faro de antes escucha en el puerto de su unidad: con --puerto, el de este despliegue es otro.
  local puerto=""
  if sudo test -f "$ANTES/esme-faro.service"; then puerto="$(sudo sed -n 's/^Environment=.*FARO_PUERTO=\([0-9][0-9]*\).*/\1/p' "$ANTES/esme-faro.service" | tail -1)"; fi
  sudo systemctl daemon-reload && sudo systemctl restart esme-faro
  if esperar "${puerto:-$PUERTO}"; then echo "Hecho: el Faro de antes vuelve a responder." >&2
  else echo "Ojo: el Faro de antes tampoco responde. Mira «sudo journalctl -u esme-faro»." >&2; fi
}

sudo systemctl enable esme-faro >/dev/null && sudo systemctl restart esme-faro
if ! esperar; then
  echo "El Faro nuevo no responde; vuelvo al código y a la configuración de antes." >&2
  sudo journalctl -u esme-faro -n 20 --no-pager >&2 || true
  volver_atras
  exit 1
fi

# La puerta de Caddy, ya comprobada. Si al ponerla Caddy no la toma, vuelven el Caddyfile y la puerta de antes (o
# ninguna, si no había): una puerta rota que se queda importada tumba a Caddy entero, con todos sus sitios, en su
# siguiente arranque. Y vuelve también el Faro de antes, que ya contaba con la dirección nueva.
# Caddyfile.antes-de-esme-faro es el Caddyfile de antes del primer despliegue: se hace una vez y no se pisa.
if [ -n "$CADDY" ]; then
  sudo test -f /etc/caddy/Caddyfile.antes-de-esme-faro || sudo cp -p /etc/caddy/Caddyfile /etc/caddy/Caddyfile.antes-de-esme-faro
  sudo cp -p /etc/caddy/Caddyfile /etc/caddy/.esme-faro.Caddyfile.antes
  if sudo test -f "$PUERTA"; then sudo cp -p "$PUERTA" /etc/caddy/.esme-faro.caddy.antes; fi
  caddyfile_con "$PUERTA" | sudo tee /etc/caddy/.esme-faro.Caddyfile.prueba >/dev/null
  sudo mv -f /etc/caddy/.esme-faro.caddy.nueva "$PUERTA"
  sudo cp /etc/caddy/.esme-faro.Caddyfile.prueba /etc/caddy/Caddyfile
  if ! { sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 && sudo systemctl reload caddy; }; then
    sudo cp /etc/caddy/.esme-faro.Caddyfile.antes /etc/caddy/Caddyfile
    if sudo test -f /etc/caddy/.esme-faro.caddy.antes; then sudo mv -f /etc/caddy/.esme-faro.caddy.antes "$PUERTA"; else sudo rm -f "$PUERTA"; fi
    echo "Caddy no aceptó la puerta: el Caddyfile y la puerta quedan como estaban. Vuelvo también al Faro de antes." >&2
    volver_atras
    exit 1
  fi
else
  echo "Aviso: no hay Caddy. El Faro escucha en 127.0.0.1:$PUERTO; ponle delante un proxy con https." >&2
fi
systemctl is-active esme-faro
echo "dominio: $DOMINIO"
REMOTO
echo
echo "Listo. Primeros pasos en el servidor:"
echo "  ${SSH[*]} $DESTINO sudo -u esme-faro esme-faro crear-creador --correo tu@correo"
echo "  ${SSH[*]} $DESTINO sudo -u esme-faro esme-faro comprobar"
