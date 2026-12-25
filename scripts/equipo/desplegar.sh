#!/usr/bin/env bash
# Monta (o actualiza) la mente de equipo de Esme en un servidor Linux por SSH.
#
#   scripts/equipo/desplegar.sh user@198.51.100.10 --llave ~/.ssh/id_ed25519_esme --nombre "Esme"
#
# Qué deja en el servidor:
#   /opt/esme-equipo          el cerebro (este repo, sólo daimon/) en un venv propio
#   /srv/esme-equipo          la mente del equipo (recuerdos, miembros.json, dueno.token: 0600, del usuario esme)
#   esme-equipo.service       systemd: arranca solo, reinicia si cae, escucha SOLO en 127.0.0.1:8791
#   Caddy :8790 → 127.0.0.1:8791   la puerta que ven los demás (sin tocar el resto del Caddyfile)
#
# Es idempotente: se puede lanzar otra vez para actualizar el código; la mente no se toca.
# El traslado a otro servidor es lo mismo apuntando a otra máquina, más copiar /srv/esme-equipo
# (ver scripts/equipo/trasladar.sh). Con un dominio, usa --direccion https://equipo.ejemplo y Caddy
# saca el certificado solo.
set -euo pipefail

DESTINO="${1:?uso: desplegar.sh usuario@servidor [--llave fichero] [--nombre texto] [--direccion url]}"; shift
LLAVE=""; NOMBRE="Esme"; DIRECCION=""
while [ $# -gt 0 ]; do
  case "$1" in
    --llave) LLAVE="$2"; shift 2 ;;
    --nombre) NOMBRE="$2"; shift 2 ;;
    --direccion) DIRECCION="$2"; shift 2 ;;
    *) echo "opción desconocida: $1" >&2; exit 2 ;;
  esac
done
HOST="${DESTINO#*@}"
[ -n "$DIRECCION" ] || DIRECCION="http://${HOST}:8790"
SSH=(ssh -o ConnectTimeout=10); [ -n "$LLAVE" ] && SSH+=(-i "$LLAVE")
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"

echo "· comprobando el servidor"
"${SSH[@]}" "$DESTINO" 'sudo -n true' || { echo "hace falta sudo sin contraseña en el servidor" >&2; exit 1; }

echo "· subiendo el cerebro"
PAQ="$(mktemp -d)/esme-equipo.tar.gz"
tar -C "$RAIZ" -czf "$PAQ" --exclude='__pycache__' daimon pyproject.toml README.md LICENSE
"${SSH[@]}" "$DESTINO" 'mkdir -p /tmp/esme-equipo-subida' && \
  "${SSH[@]}" "$DESTINO" 'cat > /tmp/esme-equipo-subida/esme.tar.gz' < "$PAQ"

# El nombre del equipo y su dirección viajan como base64: nada del texto se interpreta en el shell remoto.
CFG64="$(printf '{"equipo_nombre": %s, "equipo_url": %s}' \
  "$(printf '%s' "$NOMBRE" | python3 -c 'import json,sys;print(json.dumps(sys.stdin.read()))')" \
  "$(printf '%s' "$DIRECCION" | python3 -c 'import json,sys;print(json.dumps(sys.stdin.read()))')" | base64 -w0)"
ESCUCHA="$(python3 -c 'import sys,urllib.parse as u;p=u.urlparse(sys.argv[1]);print(f"{p.hostname}:{p.port}" if p.scheme=="http" else p.hostname)' "$DIRECCION")"
PERMITIDO="$(python3 -c 'import sys,urllib.parse as u;print(u.urlparse(sys.argv[1]).hostname)' "$DIRECCION")"

echo "· instalando en el servidor"
"${SSH[@]}" "$DESTINO" "CFG64='$CFG64' ESCUCHA='$ESCUCHA' PERMITIDO='$PERMITIDO' bash -s" <<'REMOTO'
set -euo pipefail
# Caddy: la puerta va en un fichero propio, importado una vez desde el Caddyfile. Se comprueba antes de tocar nada, con
# un Caddyfile de prueba en la misma carpeta (los import relativos se leen igual) que importa la puerta nueva: si Caddy
# no la aceptaría, no se toca ni la mente ni Caddy. Los temporales se borran al salir, salga bien o mal.
PUERTA=/etc/caddy/esme-equipo.caddy
CADDY=""
if command -v caddy >/dev/null && sudo test -f /etc/caddy/Caddyfile; then CADDY=1; fi
trap 'sudo rm -f /etc/caddy/.esme-equipo.* 2>/dev/null || true' EXIT
# El Caddyfile de ahora importando $1 en lugar de la puerta: una sola vez, y al final si aún no la importaba.
caddyfile_con() {
  sudo awk -v puerta="$PUERTA" -v otra="$1" '
    { l = $0; gsub(/^[ \t]+|[ \t]+$/, "", l); n = split(l, w, /[ \t]+/)
      if (n == 2 && w[1] == "import" && w[2] == puerta) { if (!hay) print "import " otra; hay = 1; next }
      print }
    END { if (!hay) print "import " otra }' /etc/caddy/Caddyfile
}
if [ -n "$CADDY" ]; then
  printf '%s {\n\treverse_proxy 127.0.0.1:8791\n}\n' "$ESCUCHA" | sudo tee /etc/caddy/.esme-equipo.caddy.nueva >/dev/null
  caddyfile_con /etc/caddy/.esme-equipo.caddy.nueva | sudo tee /etc/caddy/.esme-equipo.Caddyfile.prueba >/dev/null
  if ! VALIDA="$(sudo caddy validate --config /etc/caddy/.esme-equipo.Caddyfile.prueba --adapter caddyfile 2>&1)"; then
    echo "Caddy no aceptaría la puerta de $ESCUCHA. La mente y Caddy siguen como estaban: no se ha tocado nada." >&2
    printf '%s\n' "$VALIDA" | grep -v '^{' | tail -n 3 >&2 || true
    exit 1
  fi
fi
id esme >/dev/null 2>&1 || sudo useradd --system --home /srv/esme-equipo --shell /usr/sbin/nologin esme
sudo mkdir -p /opt/esme-equipo /srv/esme-equipo
sudo rm -rf /opt/esme-equipo/src && sudo mkdir -p /opt/esme-equipo/src
sudo tar -C /opt/esme-equipo/src -xzf /tmp/esme-equipo-subida/esme.tar.gz && rm -rf /tmp/esme-equipo-subida
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sudo env UV_INSTALL_DIR=/usr/local/bin sh
sudo uv venv --quiet --python 3.13 /opt/esme-equipo/venv 2>/dev/null || sudo uv venv --quiet /opt/esme-equipo/venv
sudo uv pip install --quiet --python /opt/esme-equipo/venv/bin/python /opt/esme-equipo/src
# La config se escribe sólo la primera vez: después la manda el dueño.
[ -f /srv/esme-equipo/config.json ] || echo "$CFG64" | base64 -d | sudo tee /srv/esme-equipo/config.json >/dev/null
sudo chown -R esme:esme /srv/esme-equipo && sudo chmod 700 /srv/esme-equipo
sudo -u esme HOME=/srv/esme-equipo /opt/esme-equipo/venv/bin/daimon modelos

# La unidad de antes, por si Caddy no toma la puerta: la mente vuelve con ella al host de la puerta que vuelve. Va con
# los demás temporales de la puerta (se borra al salir).
if [ -n "$CADDY" ] && sudo test -f /etc/systemd/system/esme-equipo.service; then
  sudo cp -p /etc/systemd/system/esme-equipo.service /etc/caddy/.esme-equipo.service.antes
fi
sudo tee /etc/systemd/system/esme-equipo.service >/dev/null <<UNIT
[Unit]
Description=Esme: la mente de equipo
After=network-online.target

[Service]
User=esme
Environment=HOME=/srv/esme-equipo
ExecStart=/opt/esme-equipo/venv/bin/daimon serve --equipo --home /srv/esme-equipo --port 8791 --host-permitido ${PERMITIDO}
Restart=on-failure
RestartSec=5
MemoryMax=2G
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/srv/esme-equipo
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload && sudo systemctl enable --now esme-equipo && sudo systemctl restart esme-equipo

# La puerta, ya comprobada. Si al ponerla Caddy no la toma, vuelven el Caddyfile y la puerta de antes (o ninguna, si
# no había): una puerta rota que se queda importada tumba a Caddy entero, con todos sus sitios, en su siguiente
# arranque. Caddyfile.antes-de-esme-equipo es el de antes del primer despliegue: se hace una vez y no se pisa.
if [ -n "$CADDY" ]; then
  sudo test -f /etc/caddy/Caddyfile.antes-de-esme-equipo || sudo cp -p /etc/caddy/Caddyfile /etc/caddy/Caddyfile.antes-de-esme-equipo
  sudo cp -p /etc/caddy/Caddyfile /etc/caddy/.esme-equipo.Caddyfile.antes
  if sudo test -f "$PUERTA"; then sudo cp -p "$PUERTA" /etc/caddy/.esme-equipo.caddy.antes; fi
  caddyfile_con "$PUERTA" | sudo tee /etc/caddy/.esme-equipo.Caddyfile.prueba >/dev/null
  sudo mv -f /etc/caddy/.esme-equipo.caddy.nueva "$PUERTA"
  sudo cp /etc/caddy/.esme-equipo.Caddyfile.prueba /etc/caddy/Caddyfile
  if ! { sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 && sudo systemctl reload caddy; }; then
    sudo cp /etc/caddy/.esme-equipo.Caddyfile.antes /etc/caddy/Caddyfile
    if sudo test -f /etc/caddy/.esme-equipo.caddy.antes; then sudo mv -f /etc/caddy/.esme-equipo.caddy.antes "$PUERTA"; else sudo rm -f "$PUERTA"; fi
    # La mente ya se reinició aceptando solo el host nuevo, al que no lleva ninguna puerta: vuelve también a la unidad
    # de antes, o daría 403 «host no permitido» a todos los que entran por la puerta que ha vuelto.
    if sudo test -f /etc/caddy/.esme-equipo.service.antes; then
      sudo cp /etc/caddy/.esme-equipo.service.antes /etc/systemd/system/esme-equipo.service
      { sudo systemctl daemon-reload && sudo systemctl restart esme-equipo; } || echo "Ojo: la mente no arrancó con la unidad de antes. Mira «sudo journalctl -u esme-equipo»." >&2
    fi
    echo "Caddy no aceptó la puerta: el Caddyfile, la puerta y el host que acepta la mente quedan como estaban" >&2; exit 1
  fi
fi
for i in $(seq 1 60); do curl -fs "http://127.0.0.1:8791/.well-known/agent.json" >/dev/null && break; sleep 2; done
systemctl is-active esme-equipo
REMOTO
echo
echo "Listo: la mente de equipo responde en ${DIRECCION}"
echo "Invita a alguien:  ${SSH[*]} $DESTINO sudo -u esme /opt/esme-equipo/venv/bin/daimon equipo --home /srv/esme-equipo invitar --para \"Nombre\""
