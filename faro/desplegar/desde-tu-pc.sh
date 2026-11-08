#!/usr/bin/env bash
# Tu PC y el Faro del servidor. Tu PC entra en tu red de Tailscale con un Tailscale propio (modo usuario: sin sudo, sin
# tocar el del sistema ni tu VPN), y por ahí llega al servidor sin la VPN de la empresa: para traerse cada 3 horas las
# copias de cada noche (la copia fuera del servidor) y para las órdenes del Faro. Lo lanzas tú, una vez, en tu terminal:
#
#   bash faro/desplegar/desde-tu-pc.sh [--usuario ubuntu] [--nodo esme-faro] [--llave ~/.ssh/id_ed25519_esme]
#                                      [--por-vpn <ip del servidor en la VPN>] [--alias-llave <su nombre en known_hosts>]
#   desde-tu-pc.sh estado      cómo está: Tailscale, la última traída y las copias de aquí
#   desde-tu-pc.sh traer       trae las copias ahora (es lo que lanza el temporizador): por Tailscale y, si no llega, por
#                              la VPN; si no hay ningún camino, mira igual lo de aquí, para avisar si se ha quedado vieja
#   desde-tu-pc.sh ssh [--sin-preguntar] [--solo-tailscale] [orden]
#                              entra en el servidor (o le manda una orden): por Tailscale y, si no entra, por la VPN. El
#                              camino se elige antes, con una sonda corta; la orden va una sola vez, por el elegido.
#                              --solo-tailscale no usa nunca la VPN.
#   desde-tu-pc.sh ordenes     rehace las órdenes del Faro del servidor (esme-faro, codigos.sh, poner-correo)
#   desde-tu-pc.sh quitar      para el temporizador y el Tailscale de este PC (las copias se quedan)
#
# Qué deja (todo en tu usuario):
#   ~/.local/share/esme-faro/pc/                     servidor.conf, este script, traer-copias.sh y el Tailscale de este PC
#   ~/.local/share/esme-faro/copias-del-servidor/    las copias traídas, comprobadas: 30 diarias y los instaladores (0700)
#   ~/.local/share/esme-faro/bin/esme-faro           la línea de órdenes del Faro del servidor, desde aquí
#   ~/.local/share/esme-faro/bin/codigos.sh          los códigos para entrar, en directo (mientras el correo va a la consola)
#   ~/.local/share/esme-faro/bin/poner-correo        pone el correo de verdad: pide la contraseña aquí, sin que se vea
#   servicios de tu usuario: esme-pc-tailscale.service, esme-faro-traer.timer (cada 3 horas) y esme-faro-aviso.service,
#   que te avisa en el escritorio si una traída falla o si la copia de aquí se ha quedado vieja, también cuando este PC
#   no tiene por dónde llegar al servidor (no llegar un rato, con el portátil sin red, no avisa).
#
# El Tailscale de este PC va con «shields up»: no acepta nada que llegue desde tu red de Tailscale (en modo usuario, lo
# que llega iría a los servicios de tu PC que solo escuchan en 127.0.0.1). Solo sale, y tampoco abre ningún puerto aquí:
# ssh llega al servidor con «tailscale nc» por el socket de este Tailscale, que solo puede abrir tu usuario. (Un proxy
# SOCKS en 127.0.0.1 no pide contraseña: cualquier programa de este PC, de cualquier usuario, entraría por él en tu red.)
# Un paso lo das tú la primera vez: entrar en tu cuenta de Tailscale con el enlace que sale (se abre solo).
set -euo pipefail

BASE="${XDG_DATA_HOME:-$HOME/.local/share}/esme-faro"
PC="$BASE/pc"
COPIAS="$BASE/copias-del-servidor"
UNIDADES="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
SOCK="$PC/tailscale/tailscaled.sock"
ESTADO_TS="$PC/tailscale/estado"
NOMBRE_PC="${ESME_PC_NODO:-esme-pc}"
CONF="$PC/servidor.conf"
dice() { printf '· %s\n' "$*"; }
falla() { printf 'No se pudo: %s\n' "$*" >&2; exit 1; }

# Los programas de Tailscale: los que bajó en-tu-pc.sh (comprobados contra su huella) o los del sistema.
TSBIN="$BASE/tailscale/tailscale" TSDBIN="$BASE/tailscale/tailscaled"
[ -x "$TSBIN" ] || TSBIN="$(command -v tailscale || true)"
[ -x "$TSDBIN" ] || { TSDBIN="$(command -v tailscaled || true)"; [ -z "$TSDBIN" ] && [ -x /usr/sbin/tailscaled ] && TSDBIN=/usr/sbin/tailscaled; }
TS() { "$TSBIN" --socket="$SOCK" "$@"; }

# servidor.conf: CLAVE=valor, una por línea. Se lee sin ejecutarlo (nada de `source`) y cada valor se comprueba. Lo
# que no conoce lo deja: el servidor.conf de antes trae una línea SOCKS=…, de cuando ssh iba por un proxy.
USUARIO=ubuntu NODO=esme-faro LLAVE="$HOME/.ssh/id_ed25519_esme" POR_VPN="" ALIAS=""
leer_conf() {
  [ -f "$CONF" ] || return 0
  local k v
  while IFS='=' read -r k v; do
    case "$k" in
      USUARIO) USUARIO="$v" ;; NODO) NODO="$v" ;; LLAVE) LLAVE="$v" ;; POR_VPN) POR_VPN="$v" ;; ALIAS) ALIAS="$v" ;;
    esac
  done < <(grep -E '^[A-Z_]+=' "$CONF" || true)
}
validar_conf() {
  [[ "$USUARIO" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || falla "el usuario del servidor no vale: «$USUARIO»"
  [[ "$NODO" =~ ^[a-z0-9][a-z0-9-]{0,62}$ ]] || falla "el nombre del servidor en Tailscale no vale: «$NODO»"
  local ruta="^/[^'\"]+\$"
  [[ "$LLAVE" =~ $ruta ]] || falla "la llave tiene que ser una ruta entera (y sin comillas): «$LLAVE»"
  [ -z "$POR_VPN" ] || [[ "$POR_VPN" =~ ^[A-Za-z0-9.:-]+$ ]] || falla "--por-vpn no vale: «$POR_VPN»"
  [ -z "$ALIAS" ] || [[ "$ALIAS" =~ ^[A-Za-z0-9.:-]+$ ]] || falla "--alias-llave no vale: «$ALIAS»"
}
# La dirección del servidor en tu red de Tailscale (vacía si este PC no está en ella o no lo ve).
ip_del_servidor() {
  [ -n "$TSBIN" ] && [ -S "$SOCK" ] || return 0
  local ip
  ip="$(TS ip -4 "$NODO" </dev/null 2>/dev/null || true)"
  if [[ "$ip" =~ ^[0-9]+(\.[0-9]+){3}$ ]]; then printf '%s' "$ip"; fi
}
# La llave del servidor ya está en known_hosts con el nombre de la VPN: por Tailscale se busca con ese nombre.
alias_llave() { printf '%s' "${ALIAS:-$POR_VPN}"; }
# Por dónde va ssh hasta el servidor por Tailscale: «tailscale nc» por el socket de este Tailscale. ssh lo lanza con un
# shell, así que las rutas van escapadas para él; y antes cambia %h, %p… por la máquina y el puerto, así que un «%» de
# las rutas va doblado.
# El escape es con barras y sin comillas (printf %q saca «$'…'» con bytes no ASCII, y dash no lo entiende; y una comilla
# simple no pasaría por el -e de rsync de traer-copias.sh).
escapar_sh() {
  local LC_ALL=C s="$1" r="" c i
  if [[ "$s" =~ [[:cntrl:]] || "$s" == *"'"* ]]; then falla "la ruta «$s» lleva una comilla simple o caracteres de control: no la puedo pasar a ssh (cámbiala de sitio)."; fi
  for ((i = 0; i < ${#s}; i++)); do
    c="${s:i:1}"
    case "$c" in [A-Za-z0-9_./-]) r+="$c" ;; *) r+="\\$c" ;; esac
  done
  printf '%s' "$r"
}
proxy_command() {
  local b s
  # Dentro de $(…) bash no sigue set -e: el fallo de una ruta se devuelve a mano.
  b="$(escapar_sh "$TSBIN")" || return 1
  s="$(escapar_sh "$SOCK")" || return 1
  printf '%s --socket=%s nc %%h %%p' "${b//\%/%%}" "${s//\%/%%}"
}

# Las órdenes del Faro del servidor, desde aquí (las de antes iban por la VPN).
# Las órdenes de $BASE/bin llaman a la copia de $PC: se instala (o se pone al día) antes de escribirlas, también con
# «ordenes» lanzado desde el repo, para que nunca apunten a un script que no existe.
instalar_scripts() {
  local aqui; aqui="$(cd "$(dirname "$0")" && pwd)"
  [ -f "$aqui/traer-copias.sh" ] || falla "no encuentro traer-copias.sh al lado de este script ($aqui)."
  install -d -m 700 "$BASE" "$PC"
  if [ "$aqui" != "$PC" ]; then install -m 700 "$aqui/desde-tu-pc.sh" "$aqui/traer-copias.sh" "$PC/"; fi
}

escribir_ordenes() {
install -d -m 700 "$BASE/bin"
local yo; yo="$(printf '%q' "$PC/desde-tu-pc.sh")"
cat > "$BASE/bin/esme-faro" <<EOF
#!/usr/bin/env bash
# La línea de órdenes del Faro, que vive en el servidor: se ejecuta allí (por Tailscale; si no llega, por la VPN).
set -euo pipefail
args=""; if [ "\$#" -gt 0 ]; then args="\$(printf "%q " "\$@")"; fi
exec /bin/bash $yo ssh "~/.local/share/esme-faro/bin/esme-faro \$args"
EOF
cat > "$BASE/bin/codigos.sh" <<EOF
#!/usr/bin/env bash
# Los códigos y enlaces para entrar en el Faro, en directo, mientras el correo va a la consola. Ctrl+C para salir.
exec /bin/bash $yo ssh "journalctl --user -u esme-faro -f -n 30 -o cat"
EOF
cat > "$BASE/bin/poner-correo" <<EOF
#!/usr/bin/env bash
# El correo de verdad en el Faro del servidor:   poner-correo tú@gmail.com   [--nombre Esme] [--prueba otro@correo]
# Con Gmail hace falta una contraseña de aplicación (https://myaccount.google.com/apppasswords). Se escribe aquí, no se
# ve al escribirla y no pasa por ninguna orden: va por ssh a faro.env del servidor (0600) y a ningún sitio más. Antes de
# dejarla puesta, el servidor manda un correo de prueba; si no sale, deja el Faro como estaba.
set -euo pipefail
[ "\$#" -ge 1 ] || { echo "uso: poner-correo tú@gmail.com [--servidor smtp.…] [--puerto 465|587] [--nombre …] [--prueba …]" >&2; exit 2; }
[ -t 0 ] || { echo "poner-correo: lánzalo en una terminal (la contraseña se pide aquí)." >&2; exit 2; }
usuario="\$1"; shift
IFS= read -rs -p "Contraseña de aplicación para \$usuario (no se ve al escribirla): " CLAVE; echo
[ -n "\$CLAVE" ] || { echo "Sin contraseña no cambio nada." >&2; exit 1; }
args="\$(printf '%q ' --usuario "\$usuario" "\$@")"
printf '%s\n' "\$CLAVE" | /bin/bash $yo ssh "bash ~/.local/share/esme-faro/app/desplegar/poner-correo.sh \$args"
EOF
chmod 700 "$BASE/bin/esme-faro" "$BASE/bin/codigos.sh" "$BASE/bin/poner-correo"
}

orden="instalar"
case "${1:-}" in estado|traer|ssh|ordenes|quitar|instalar) orden="$1"; shift ;; esac

case "$orden" in
  ssh)
    leer_conf; validar_conf
    vpn="$POR_VPN" solo_ts=0
    # El tiempo de espera va aparte de las demás opciones: con -o, ssh se queda con el primer valor de cada una, y la
    # sonda necesita el suyo.
    o=(-o ServerAliveInterval=15 -i "$LLAVE" -o IdentitiesOnly=yes)
    while :; do
      case "${1:-}" in
        # Para scripts: que no pregunte nada (ni la llave del servidor ni contraseñas); si no puede entrar, que falle.
        --sin-preguntar) o+=(-o BatchMode=yes); shift ;;
        # Para comprobar Tailscale (el instalador): si por ahí no entra, que falle, aunque la VPN sí entrase.
        --solo-tailscale) vpn="" solo_ts=1; shift ;;
        *) break ;;
      esac
    done
    ip="$(ip_del_servidor)"
    ts=()
    if [ -n "$ip" ]; then
      pcmd="$(proxy_command)" # (una asignación sola, para que una ruta que no vale pare aquí: set -e)
      ts=(-o "ProxyCommand=$pcmd")
      al="$(alias_llave)"; [ -n "$al" ] && ts+=(-o "HostKeyAlias=$al")
    fi
    ruta=""
    if [ -n "$ip" ] && [ -n "$vpn" ]; then
      # Con dos caminos, se elige ANTES de lanzar la orden, y la orden va una sola vez: después no se puede saber si un
      # 255 es que ssh no llegó o que se pulsó Ctrl+C (ssh sale con 255 también entonces), y repetirla por la VPN
      # lanzaría dos veces lo que ya corría. La sonda no pregunta nada y no lee la entrada (-n y </dev/null): poner-correo
      # manda la contraseña por la entrada, y tiene que llegar entera a la orden. Ctrl+C mientras sondea es salir.
      trap 'exit 130' INT TERM HUP
      if err="$(ssh -n -o BatchMode=yes -o ConnectTimeout=10 "${o[@]}" "${ts[@]}" "$USUARIO@$ip" true 2>&1 >/dev/null </dev/null)"; then
        ruta=ts
      else
        err="${err//$'\r'/}" err="${err##*$'\n'}" # de lo que dijo ssh, la última línea (sin el \r de su final)
        if [[ "$err" == *"Permission denied"* ]]; then
          # Llegó hasta pedir la llave: Tailscale llega y el servidor es el bueno. Es que la llave tiene frase y no hay
          # agente; por la VPN pasaría lo mismo. La orden va por Tailscale y ssh pedirá la frase.
          ruta=ts
        else
          ruta=vpn
          echo "(Por Tailscale no entro en el servidor${err:+ («$err»)}: voy por la VPN de la empresa.)" >&2
        fi
      fi
      trap - INT TERM HUP
    elif [ -n "$ip" ]; then
      ruta=ts
    elif [ -n "$vpn" ]; then
      ruta=vpn
    fi
    case "$ruta" in
      ts) exec ssh -o ConnectTimeout=20 "${o[@]}" "${ts[@]}" "$USUARIO@$ip" "$@" ;;
      vpn) exec ssh -o ConnectTimeout=20 "${o[@]}" "$USUARIO@$vpn" "$@" ;;
    esac
    if [ "$solo_ts" = 1 ]; then
      echo "No llego al servidor por Tailscale: este PC no lo ve en su red (desde-tu-pc.sh estado)." >&2
    else
      echo "No llego al servidor: este PC no lo ve en Tailscale (desde-tu-pc.sh estado) y no hay VPN configurada." >&2
    fi
    exit 255
    ;;
  traer)
    leer_conf; validar_conf
    quedan="${ESME_PC_QUEDAN:-30}"
    comun=(--a "$COPIAS" --llave "$LLAVE" --quedan "$quedan")
    ip="$(ip_del_servidor)"
    r="" # vacío mientras no se haya podido intentar por ningún camino
    if [ -n "$ip" ]; then
      a=(); al="$(alias_llave)"; [ -n "$al" ] && a=(--alias-llave "$al")
      pcmd="$(proxy_command)"
      set +e; /bin/bash "$PC/traer-copias.sh" --desde "$USUARIO@$ip" --proxy-command "$pcmd" "${a[@]}" "${comun[@]}"; r=$?; set -e
    else
      echo "Este PC no ve el servidor en Tailscale (¿esme-pc-tailscale en marcha y con sesión?)." >&2
    fi
    # 75 y 76 son «no llegué» (con lo de aquí al día, o no): entonces, por la VPN si la hay. Un 1 es que llegó y algo
    # falló allí o al traerlo: por la VPN pasaría lo mismo.
    if { [ -z "$r" ] || [ "$r" = 75 ] || [ "$r" = 76 ]; } && [ -n "$POR_VPN" ]; then
      echo "Pruebo por la VPN de la empresa." >&2
      set +e; /bin/bash "$PC/traer-copias.sh" --desde "$USUARIO@$POR_VPN" "${comun[@]}"; r=$?; set -e
    fi
    if [ -z "$r" ]; then
      # Sin ningún camino no se trae nada, pero se mira igual lo de aquí: si este PC pierde Tailscale (la llave del nodo
      # caduca a los 180 días) y no hay VPN, una copia que se queda vieja tiene que avisar (76), no darse por buena.
      echo "No hay por dónde llegar al servidor: miro cómo está lo de aquí." >&2
      set +e; /bin/bash "$PC/traer-copias.sh" --solo-mirar --a "$COPIAS" --quedan "$quedan"; r=$?; set -e
    fi
    exit "$r"
    ;;
  estado)
    leer_conf
    systemctl --user --no-pager status esme-pc-tailscale.service esme-faro-traer.timer esme-faro-traer.service 2>/dev/null \
      | grep -E '^● |Active:|Trigger:' || true
    if [ -n "$TSBIN" ] && [ -S "$SOCK" ]; then
      ip="$(ip_del_servidor)"
      if [ -n "$ip" ]; then echo "Tailscale: este PC ve «$NODO» en tu red."; else echo "Tailscale: este PC no ve «$NODO» (TS status: $(TS status 2>&1 | tail -n 1))."; fi
    else
      echo "Tailscale de este PC: apagado."
    fi
    if [ -d "$COPIAS/diarias" ]; then
      mapfile -t aqui < <(find "$COPIAS/diarias" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' | sort)
      n="${#aqui[@]}"
      if [ "$n" -gt 0 ]; then echo "Copias aquí: $n diarias, la última de ${aqui[$((n - 1))]:0:10}, en $COPIAS"; else echo "Copias aquí: ninguna todavía."; fi
    fi
    journalctl --user -u esme-faro-traer.service -n 3 -o cat --no-pager 2>/dev/null || true
    exit 0
    ;;
  ordenes)
    leer_conf; validar_conf; instalar_scripts; escribir_ordenes
    dice "órdenes del Faro del servidor en $BASE/bin: esme-faro, codigos.sh y poner-correo."
    exit 0
    ;;
  quitar)
    systemctl --user disable --now esme-faro-traer.timer esme-pc-tailscale.service 2>/dev/null || true
    dice "parado. Las copias siguen en $COPIAS; para volver: bash $PC/desde-tu-pc.sh"
    exit 0
    ;;
esac

# ── instalar ──────────────────────────────────────────────────────────────────────────────────────────────────────────
leer_conf
while [ "$#" -gt 0 ]; do
  case "$1" in
    --usuario) USUARIO="${2:-}"; shift 2 ;;
    --nodo) NODO="${2:-}"; shift 2 ;;
    --llave) LLAVE="${2:-}"; shift 2 ;;
    --por-vpn) POR_VPN="${2:-}"; shift 2 ;;
    --alias-llave) ALIAS="${2:-}"; shift 2 ;;
    --socks) echo "desde-tu-pc: --socks ya no existe: ssh llega al servidor por «tailscale nc», sin abrir ningún puerto." >&2; exit 2 ;;
    *) echo "desde-tu-pc: no conozco «$1». Mira la cabecera de este script." >&2; exit 2 ;;
  esac
done
LLAVE="${LLAVE/#\~/$HOME}"
validar_conf
[ "$(id -u)" != 0 ] || falla "lánzalo con tu usuario, no como root."
if ! command -v systemctl >/dev/null || ! systemctl --user show-environment >/dev/null 2>&1; then
  falla "hace falta systemd de usuario (systemctl --user): lánzalo en una terminal de tu sesión."
fi
for p in rsync ssh flock sha256sum sha512sum python3; do command -v "$p" >/dev/null || falla "falta «$p» (sudo apt install rsync openssh-client)."; done
[ -r "$LLAVE" ] || falla "no encuentro la llave del servidor en $LLAVE (--llave)."
if [ -z "$TSBIN" ] || [ -z "$TSDBIN" ]; then
  falla "no encuentro Tailscale: lanza antes faro/desplegar/en-tu-pc.sh (lo baja comprobado) o instálalo."
fi
# ssh llega al servidor con «tailscale nc»: sin esa orden no hay camino. Se mira en la ayuda de «nc» y, por si cambia su
# forma, en la lista de órdenes de la ayuda general.
tiene_nc() {
  local ayuda lista=$'(^|\n)[[:space:]]+nc[[:space:]]'
  ayuda="$("$TSBIN" nc --help 2>&1 </dev/null || true)"
  [[ "$ayuda" == *"tailscale nc"* ]] && return 0
  ayuda="$("$TSBIN" --help 2>&1 </dev/null || true)"
  [[ "$ayuda" =~ $lista ]]
}
tiene_nc || falla "el tailscale de este PC ($TSBIN) no tiene la orden «nc», que es por donde ssh llega al servidor: pon uno más nuevo (faro/desplegar/en-tu-pc.sh lo baja comprobado)."

install -d -m 700 "$BASE" "$PC" "$PC/tailscale" "$ESTADO_TS" "$COPIAS" "$BASE/bin"
install -d -m 755 "$UNIDADES"
instalar_scripts
umask 077
cat > "$CONF.nuevo" <<EOF
# El servidor del Faro, visto desde este PC (desde-tu-pc.sh). Se lee sin ejecutarlo: CLAVE=valor.
USUARIO=$USUARIO
NODO=$NODO
LLAVE=$LLAVE
POR_VPN=$POR_VPN
ALIAS=$ALIAS
EOF
mv -f "$CONF.nuevo" "$CONF"

# El Tailscale de este PC, sin --socks5-server: ese proxy no pide nada y lo podría usar cualquier programa de este PC.
# ssh entra con «tailscale nc» por el socket, en una carpeta que solo abre tu usuario.
cat > "$UNIDADES/esme-pc-tailscale.service" <<EOF
[Unit]
Description=Tailscale propio de este PC para llegar al Faro (modo usuario, nodo $NOMBRE_PC, solo sale)
[Service]
ExecStart=$TSDBIN --tun=userspace-networking --socket=$SOCK --statedir=$ESTADO_TS --port=0
Restart=on-failure
UMask=0077
[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload
systemctl --user enable esme-pc-tailscale.service >/dev/null
systemctl --user restart esme-pc-tailscale.service
for _ in $(seq 50); do [ -S "$SOCK" ] && break; sleep 0.2; done
[ -S "$SOCK" ] || falla "el Tailscale de este PC no arrancó: journalctl --user -u esme-pc-tailscale -n 30"
# Recién arrancado tarda unos segundos en saber si ya tiene sesión: mientras tanto parecería que hay que entrar otra vez.
estado_ts() {
  local s
  s="$(TS status --json 2>/dev/null | python3 -I -c 'import json,sys
try: print(json.load(sys.stdin).get("BackendState",""))
except Exception: print("")' 2>/dev/null || true)"
  case "$s" in Running) echo dentro ;; ""|NoState|Starting) echo arrancando ;; *) echo fuera ;; esac
}
for _ in $(seq 40); do [ "$(estado_ts)" = arrancando ] || break; sleep 0.25; done

if [ "$(estado_ts)" != dentro ]; then
  dice "entra en tu cuenta de Tailscale (la misma del Faro) con el enlace que se abre ahora. Si no se abre, cópialo de aquí."
  dice "este paso espera hasta que entres (como mucho 15 minutos)."
  salida="$(mktemp "$PC/.entrar.XXXXXX")"
  TS up --hostname="$NOMBRE_PC" --shields-up --timeout=15m >"$salida" 2>&1 &
  up=$!
  abierto=""
  while kill -0 "$up" 2>/dev/null; do
    if [ -z "$abierto" ]; then
      enlace="$(grep -oE 'https://login\.tailscale\.com/[A-Za-z0-9/_.?=&-]+' "$salida" || true)"
      if [ -n "$enlace" ]; then
        enlace="${enlace%%$'\n'*}"; abierto=1
        printf '\n    %s\n\n' "$enlace"
        xdg-open "$enlace" >/dev/null 2>&1 || true
      fi
    fi
    sleep 0.5
  done
  if ! wait "$up"; then cat "$salida" >&2; rm -f "$salida"; falla "no se entró en Tailscale a tiempo. Lánzalo otra vez cuando quieras."; fi
  rm -f "$salida"
fi
TS set --shields-up=true >/dev/null 2>&1 || dice "OJO: no pude poner «shields up» en el Tailscale de este PC: TS set --shields-up=true"
yo="$(TS ip -4 </dev/null 2>/dev/null || true)"
dice "este PC ya está en tu red de Tailscale${yo:+ ($yo)}."

# El servidor, visto desde aquí.
ip=""
for _ in $(seq 20); do ip="$(ip_del_servidor)"; [ -n "$ip" ] && break; sleep 0.5; done
[ -n "$ip" ] || falla "este PC está en Tailscale, pero no ve «$NODO»: ¿has entrado con la misma cuenta que el Faro? Míralo en https://login.tailscale.com/admin/machines"
dice "veo el servidor «$NODO» en tu red."
# Solo por Tailscale: si se dejara volver por la VPN, con la VPN encendida esto pasaría aunque Tailscale no entrase.
set +e; prueba="$(bash "$PC/desde-tu-pc.sh" ssh --sin-preguntar --solo-tailscale true </dev/null 2>&1)"; r=$?; set -e
[ "$r" = 0 ] || falla "no entro en el servidor por ssh por Tailscale ($prueba). Si dice «Host key verification failed», pon --alias-llave con el nombre con el que lo tienes en ~/.ssh/known_hosts."
dice "entro en el servidor por Tailscale, sin la VPN."

escribir_ordenes

# La traída de cada 3 horas, y el aviso si falla. 75 (no llegar al servidor con lo de aquí al día) no es un fallo; 76
# (no llegar con lo de aquí viejo o vacío), sí.
cat > "$UNIDADES/esme-faro-traer.service" <<EOF
[Unit]
Description=Traer a este PC las copias del Faro del servidor
Wants=esme-pc-tailscale.service
After=esme-pc-tailscale.service network-online.target
OnFailure=esme-faro-aviso.service
[Service]
Type=oneshot
ExecStart=/bin/bash $PC/desde-tu-pc.sh traer
SuccessExitStatus=75
UMask=0077
Nice=10
IOSchedulingClass=idle
TimeoutStartSec=2h
EOF
cat > "$UNIDADES/esme-faro-traer.timer" <<EOF
[Unit]
Description=Traer a este PC las copias del Faro del servidor, cada 3 horas
[Timer]
OnCalendar=*-*-* 00/3:15:00
RandomizedDelaySec=10m
Persistent=true
[Install]
WantedBy=timers.target
EOF
AVISO="$(command -v notify-send || true)"
[ -n "$AVISO" ] || dice "OJO: sin notify-send, el aviso de una traída fallida solo queda en el registro (desde-tu-pc.sh estado)."
cat > "$UNIDADES/esme-faro-aviso.service" <<EOF
[Unit]
Description=Aviso en el escritorio: la copia del Faro no se trajo bien
[Service]
Type=oneshot
ExecStart=-${AVISO:-/bin/true} -u critical -a Esme "La copia del Faro no se trajo bien" "Mira qué pasó: bash $PC/desde-tu-pc.sh estado"
EOF
systemctl --user daemon-reload
systemctl --user enable esme-faro-traer.timer >/dev/null

dice "trayendo las copias por primera vez (los instaladores pueden tardar)…"
set +e; bash "$PC/desde-tu-pc.sh" traer; r=$?; set -e
systemctl --user start esme-faro-traer.timer
if [ "$r" = 0 ]; then dice "copias traídas a $COPIAS."; else dice "OJO: la primera traída no acabó bien (lo de arriba dice por qué). El temporizador lo vuelve a intentar cada 3 horas."; fi
cat <<EOF

Listo. Desde este PC, sin la VPN:
  · las copias del servidor llegan solas cada 3 horas a $COPIAS (si algo falla, te avisa el escritorio)
  · $BASE/bin/esme-faro …      la línea de órdenes del Faro del servidor
  · $BASE/bin/codigos.sh       los códigos para entrar, en directo
  · $BASE/bin/poner-correo tú@gmail.com   el correo de verdad
  · bash $PC/desde-tu-pc.sh estado
EOF
