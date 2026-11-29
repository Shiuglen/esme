#!/usr/bin/env bash
# Despliegue endurecido solo por llave SSH hacia el nodo dedicado Faro (`ops@10.0.0.20`).
# Garantías fail-closed:
#  - `set -euo pipefail` + `umask 077`.
#  - SOLO autenticación por llave SSH (`BatchMode=yes`, `PasswordAuthentication=no`, `KbdInteractiveAuthentication=no`,
#    `PubkeyAuthentication=yes`, `StrictHostKeyChecking=yes`, `IdentitiesOnly=yes`).
#  - JAMÁS acepta contraseñas ni `sshpass` (aborta si `SSHPASS` está definido en el entorno).
#  - Empaqueta código excluyendo secretos, `.env*`, `*.pem`, `mente_v2`, `.git`, `node_modules` y `sesion.json`.
#  - Crea backup previo con marca temporal en el servidor remoto antes de activar la nueva versión.
#  - Instala unidad `systemd` enlazada EXCLUSIVAMENTE a bucle local `127.0.0.1` (acceso vía túnel SSH / VPN).
set -euo pipefail
umask 077

if [[ -n "${SSHPASS:-}" ]]; then
  echo "[desplegar-faro-133] ERROR: variable SSHPASS detectada; prohibido desplegar con contraseñas." >&2
  exit 2
fi

HOST="10.0.0.20"
USUARIO="ice"
PUERTO_SSH="22"
PUERTO_ESME="3840"
DIR_REMOTO="/opt/esme-faro"
SSH_BIN="/usr/bin/ssh"
DRY_RUN="0"

uso() {
  cat <<'EOF'
Uso: desplegar-faro-133.sh [opciones]
  --host <ip-o-host>      Host remoto destino (defecto: 10.0.0.20)
  --usuario <usuario>     Usuario SSH remoto (defecto: ice)
  --puerto-ssh <puerto>   Puerto SSH remoto (defecto: 22)
  --puerto-esme <puerto>  Puerto HTTP local de Esme en el servidor (defecto: 3840, solo 127.0.0.1)
  --dir-remoto <ruta>     Carpeta de despliegue remoto (defecto: /opt/esme-faro)
  --ssh-bin <ruta>        Binario SSH explícito (defecto: /usr/bin/ssh)
  --dry-run               Valida parámetros y muestra el plan sin abrir conexiones ni modificar nada
  --ayuda                 Muestra esta ayuda
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) HOST="${2:?falta valor para --host}"; shift 2 ;;
    --usuario) USUARIO="${2:?falta valor para --usuario}"; shift 2 ;;
    --puerto-ssh) PUERTO_SSH="${2:?falta valor para --puerto-ssh}"; shift 2 ;;
    --puerto-esme) PUERTO_ESME="${2:?falta valor para --puerto-esme}"; shift 2 ;;
    --dir-remoto) DIR_REMOTO="${2:?falta valor para --dir-remoto}"; shift 2 ;;
    --ssh-bin) SSH_BIN="${2:?falta valor para --ssh-bin}"; shift 2 ;;
    --dry-run) DRY_RUN="1"; shift ;;
    --ayuda|-h) uso; exit 0 ;;
    *) echo "[desplegar-faro-133] ERROR: argumento desconocido: $1" >&2; exit 2 ;;
  esac
done

# Validación estricta anti-inyección de argumentos
if [[ ! "$HOST" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "[desplegar-faro-133] ERROR: --host inválido: $HOST" >&2; exit 2
fi
if [[ ! "$USUARIO" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]]; then
  echo "[desplegar-faro-133] ERROR: --usuario inválido: $USUARIO" >&2; exit 2
fi
if [[ ! "$PUERTO_SSH" =~ ^[0-9]{1,5}$ ]] || (( PUERTO_SSH < 1 || PUERTO_SSH > 65535 )); then
  echo "[desplegar-faro-133] ERROR: --puerto-ssh fuera de rango: $PUERTO_SSH" >&2; exit 2
fi
if [[ ! "$PUERTO_ESME" =~ ^[0-9]{1,5}$ ]] || (( PUERTO_ESME < 1024 || PUERTO_ESME > 65535 )); then
  echo "[desplegar-faro-133] ERROR: --puerto-esme debe estar en 1024..65535: $PUERTO_ESME" >&2; exit 2
fi
if [[ ! "$DIR_REMOTO" =~ ^/[A-Za-z0-9._/-]+$ ]] || [[ "$DIR_REMOTO" == *".."* ]]; then
  echo "[desplegar-faro-133] ERROR: --dir-remoto inválido: $DIR_REMOTO" >&2; exit 2
fi
if [[ "$SSH_BIN" == *"sshpass"* ]] || [[ ! -x "$SSH_BIN" ]]; then
  echo "[desplegar-faro-133] ERROR: --ssh-bin no ejecutable o prohibido: $SSH_BIN" >&2; exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HARNESS_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DESTINO="${USUARIO}@${HOST}"

SSH_OPTS=(
  -p "$PUERTO_SSH"
  -o BatchMode=yes
  -o PasswordAuthentication=no
  -o KbdInteractiveAuthentication=no
  -o PubkeyAuthentication=yes
  -o StrictHostKeyChecking=yes
  -o IdentitiesOnly=yes
  -o ConnectTimeout=10
  -o ServerAliveInterval=15
  -o ServerAliveCountMax=2
)

UNIDAD_SYSTEMD="$(cat <<EOF
[Unit]
Description=Esme Estudio v3 · Faro 24/7 (solo bucle local 127.0.0.1)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${DIR_REMOTO}/actual/harness
ExecStart=/usr/bin/env node ${DIR_REMOTO}/actual/harness/bin/esme-arrancar.mjs --puerto ${PUERTO_ESME} --datos ${DIR_REMOTO}/datos
Restart=on-failure
RestartSec=3
UMask=0077
NoNewPrivileges=yes

[Install]
WantedBy=default.target
EOF
)"

if [[ "$DRY_RUN" == "1" ]]; then
  echo "[desplegar-faro-133] DRY-RUN verificado (solo llave SSH, 0 contraseñas):"
  echo "  destino:      ${DESTINO}:${PUERTO_SSH}"
  echo "  origen:       ${HARNESS_DIR}"
  echo "  dir_remoto:   ${DIR_REMOTO}"
  echo "  puerto_esme:  127.0.0.1:${PUERTO_ESME}"
  echo "  preparacion:  ssh-copy-id -p ${PUERTO_SSH} ${DESTINO}"
  exit 0
fi

# 1. Verificar conectividad SSH estrictamente por llave (0 contraseñas)
echo "[desplegar-faro-133] 1/5 Verificando acceso solo por llave SSH a ${DESTINO}..."
if ! "$SSH_BIN" "${SSH_OPTS[@]}" "$DESTINO" "printf 'SSH_KEY_OK\n'" >/dev/null 2>&1; then
  echo "[desplegar-faro-133] ERROR: no fue posible autenticar por llave SSH en ${DESTINO}." >&2
  echo "  Prepara tu llave sin contraseñas en disco con: ssh-copy-id -p ${PUERTO_SSH} ${DESTINO}" >&2
  exit 1
fi

# 2. Backup previo con marca temporal y preparación de directorios 0700 en el servidor remoto
MARCA_TS="$(date -u +%Y%m%dT%H%M%SZ)"
echo "[desplegar-faro-133] 2/5 Creando respaldo previo (${MARCA_TS}) en ${DIR_REMOTO}..."
"$SSH_BIN" "${SSH_OPTS[@]}" "$DESTINO" \
  "mkdir -p '${DIR_REMOTO}/releases' '${DIR_REMOTO}/backups' '${DIR_REMOTO}/datos' && chmod 700 '${DIR_REMOTO}/datos' && if [ -d '${DIR_REMOTO}/actual' ]; then cp -a '${DIR_REMOTO}/actual' '${DIR_REMOTO}/backups/respaldo-${MARCA_TS}'; fi && mkdir -p '${DIR_REMOTO}/releases/${MARCA_TS}/harness'"

# 3. Empaquetado limpio por stdio excluyendo credenciales/llaves/bases personales (preserva código fuente `src/aislamiento/secretos.ts`)
echo "[desplegar-faro-133] 3/5 Sincronizando paquete limpio (0 secretos, 0 mente_v2, 0 .env)..."
tar -C "$HARNESS_DIR" \
  --exclude='.git' \
  --exclude='node_modules' \
  --exclude='.env' \
  --exclude='.env.*' \
  --exclude='*.env' \
  --exclude='*.pem' \
  --exclude='*.key' \
  --exclude='*.secret' \
  --exclude='*secrets*.json' \
  --exclude='*claves.env*' \
  --exclude='.credentials*' \
  --exclude='sesion.json' \
  --exclude='mente_v2' \
  -czf - . \
  | "$SSH_BIN" "${SSH_OPTS[@]}" "$DESTINO" \
    "tar -xzf - -C '${DIR_REMOTO}/releases/${MARCA_TS}/harness' && ln -sfn '${DIR_REMOTO}/releases/${MARCA_TS}' '${DIR_REMOTO}/actual'"

# 4. Instalar unidad systemd --user endurecida (solo loopback 127.0.0.1)
echo "[desplegar-faro-133] 4/5 Instalando unidad systemd --user loopback (127.0.0.1:${PUERTO_ESME})..."
printf '%s\n' "$UNIDAD_SYSTEMD" \
  | "$SSH_BIN" "${SSH_OPTS[@]}" "$DESTINO" \
    "mkdir -p \"\${HOME}/.config/systemd/user\" && cat > \"\${HOME}/.config/systemd/user/esme-faro.service\" && chmod 600 \"\${HOME}/.config/systemd/user/esme-faro.service\" && if command -v systemctl >/dev/null 2>&1 && systemctl --user status >/dev/null 2>&1; then systemctl --user daemon-reload && systemctl --user enable --now esme-faro.service; else echo '[desplegar-faro-133] AVISO: bus systemd --user no disponible en esta sesión; unidad instalada sin activar' >&2; fi"

# 5. Verificación remota de salud HTTP en 127.0.0.1
echo "[desplegar-faro-133] 5/5 Verificando salud HTTP en 127.0.0.1:${PUERTO_ESME}..."
"$SSH_BIN" "${SSH_OPTS[@]}" "$DESTINO" \
  "curl -fsS --max-time 5 'http://127.0.0.1:${PUERTO_ESME}/portal/estado' >/dev/null || curl -fsS --max-time 5 'http://127.0.0.1:${PUERTO_ESME}/estudio' >/dev/null"

echo "[desplegar-faro-133] Despliegue completado en ${DESTINO} (túnel seguro: ssh -N -L ${PUERTO_ESME}:127.0.0.1:${PUERTO_ESME} ${DESTINO})."
