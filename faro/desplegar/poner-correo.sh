#!/usr/bin/env bash
# Pone el correo de verdad (SMTP) en un Faro montado con en-tu-pc.sh. Se lanza en el servidor, normalmente desde el PC
# del creador por ssh, con la contraseña por la entrada (una línea) y nunca en la orden, que se ve en `ps`:
#
#   printf '%s\n' "$CLAVE" | ssh servidor 'bash ~/.local/share/esme-faro/app/desplegar/poner-correo.sh --usuario tú@gmail.com'
#
# Lanzado a mano en una terminal del servidor, pide la contraseña con un aviso y sin que se vea al escribirla.
#
#   --usuario <correo>    la cuenta del SMTP; también es el remitente (Gmail no deja mandar desde otra dirección)
#   --servidor <host>     el servidor SMTP (por defecto smtp.gmail.com)
#   --puerto <n>          465 (TLS de entrada, por defecto) o 587 (STARTTLS, obligatorio)
#   --nombre <texto>      el nombre del remitente (por defecto «Esme»)
#   --prueba <correo>     a quién va el correo de prueba (por defecto, a --usuario)
#
# Lo que hace, y en este orden, para que faro.env no tenga nunca una configuración sin probar ni a medias:
#   1. Escribe al lado la configuración nueva (.faro.env.nuevo, 0600): faro.env con FARO_CORREO=smtp, FARO_SMTP_URL y
#      FARO_REMITENTE en lugar de los que hubiera, y sin el comentario de una vez anterior. El usuario y la contraseña
#      van cifrados para una URL.
#   2. Manda un correo de prueba con ella (FARO_ENV=.faro.env.nuevo esme-faro probar-correo): la URL va en ese fichero,
#      nunca en la orden. Si no sale, borra el nuevo y se va: faro.env no se ha tocado.
#   3. Guarda una copia de faro.env (faro.env.antes-correo), pone el nuevo en su lugar de golpe (mv) y reinicia el Faro.
#      Si no responde, vuelve a la de antes y lo reinicia otra vez. Si a mitad llega un Ctrl+C, se cae ssh o lo paran
#      (INT, HUP, TERM), también vuelve a la de antes y lo reinicia con ella.
#   4. Al terminar bien, borra la copia: la contraseña no se queda en ningún sitio más que en faro.env.
#
# Una copia faro.env.antes-correo que ya esté al empezar es de una vez que se cortó sin poder recoger (un apagón, un
# kill -9). Como faro.env solo recibe configuraciones que ya mandaron su correo de prueba, lo que tiene faro.env es lo
# bueno y lo más nuevo, y la copia, lo de una vez anterior: se borra (puede guardar una contraseña vieja) y se sigue.
#
# Con otra instalación: FARO_CONF (carpeta de faro.env), ESME_FARO (la línea de órdenes, que tiene que leer FARO_ENV),
# FARO_SERVICIO (la unidad de systemd --user), FARO_PUERTO (donde escucha, para ver que responde).
set -euo pipefail

CONF="${FARO_CONF:-$HOME/.config/esme-faro}"
ENV="$CONF/faro.env"
FARO="${ESME_FARO:-$HOME/.local/share/esme-faro/bin/esme-faro}"
SERVICIO="${FARO_SERVICIO:-esme-faro}"
PUERTO_FARO="${FARO_PUERTO:-8787}"
ANTES="$CONF/faro.env.antes-correo"
NUEVO="$CONF/.faro.env.nuevo"
VUELTA="$CONF/.faro.env.vuelta"

dice() { printf '%s\n' "$*"; }
falla() { printf 'poner-correo: %s\n' "$*" >&2; exit 1; }

USUARIO="" SERVIDOR="smtp.gmail.com" PUERTO="465" NOMBRE="Esme" PRUEBA=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --usuario) USUARIO="${2:-}"; shift 2 ;;
    --servidor) SERVIDOR="${2:-}"; shift 2 ;;
    --puerto) PUERTO="${2:-}"; shift 2 ;;
    --nombre) NOMBRE="${2:-}"; shift 2 ;;
    --prueba) PRUEBA="${2:-}"; shift 2 ;;
    *) falla "no conozco «$1». Mira la cabecera de este script." ;;
  esac
done

# Lo que va a faro.env se valida: un valor con comillas, «$», «<», «>», barras invertidas o saltos de línea rompería el
# fichero o lo que lo lee (systemd y el envoltorio esme-faro).
CORREO_RE='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
[[ "$USUARIO" =~ $CORREO_RE ]] || falla "falta --usuario con un correo (el de la cuenta del SMTP)."
[ -n "$PRUEBA" ] || PRUEBA="$USUARIO"
[[ "$PRUEBA" =~ $CORREO_RE ]] || falla "--prueba tiene que ser un correo."
[[ "$SERVIDOR" =~ ^[A-Za-z0-9.-]+$ ]] || falla "--servidor tiene que ser un nombre de servidor (como smtp.gmail.com)."
[[ "$PUERTO" =~ ^(465|587)$ ]] || falla "--puerto tiene que ser 465 (TLS) o 587 (STARTTLS)."
[[ "$NOMBRE" =~ ^[[:alnum:]\ ._-]{1,40}$ ]] || falla "--nombre: hasta 40 letras, números, espacios, puntos o guiones."
[ -f "$ENV" ] || falla "no encuentro $ENV: ¿el Faro está montado con en-tu-pc.sh?"
[ -x "$FARO" ] || falla "no encuentro la línea de órdenes del Faro en $FARO."
# La prueba se hace con FARO_ENV apuntando al fichero nuevo. Una línea de órdenes de antes no sabe de FARO_ENV: probaría
# el faro.env de siempre y el correo «no saldría» por otro motivo. Mejor decirlo claro.
grep -q -- FARO_ENV "$FARO" || falla "la línea de órdenes del Faro ($FARO) es de antes y no sabe probar una configuración sin ponerla. Vuelve a lanzar en-tu-pc.sh para ponerla al día."

# La contraseña, de la entrada. En una terminal se pide con un aviso y sin eco (si no, se vería al escribirla y se
# quedaría en el historial de la terminal); por ssh llega en una línea. Gmail la enseña en grupos de cuatro con
# espacios, que no son parte de ella.
CLAVE=""
if [ -t 0 ]; then
  IFS= read -rs -p 'Contraseña de la cuenta de correo (no se ve al escribirla): ' CLAVE || true
  echo >&2
else
  IFS= read -r CLAVE || true
fi
CLAVE="${CLAVE%$'\r'}"
if [ "$SERVIDOR" = smtp.gmail.com ]; then CLAVE="${CLAVE//[[:space:]]/}"; fi
[ -n "$CLAVE" ] || falla "no ha llegado la contraseña por la entrada (una línea)."

# Cifrada para una URL: todo lo que no sea letra, número o -._~ va como %XX (byte a byte, también lo que no es ASCII).
url_cifrar() {
  local LC_ALL=C s="$1" r="" c i
  for ((i = 0; i < ${#s}; i++)); do
    c="${s:i:1}"
    case "$c" in [A-Za-z0-9._~-]) r+="$c" ;; *) r+="$(printf '%%%02X' "'$c")" ;; esac
  done
  printf '%s' "$r"
}
if [ "$PUERTO" = 465 ]; then
  SMTP_URL="smtps://$(url_cifrar "$USUARIO"):$(url_cifrar "$CLAVE")@$SERVIDOR:465"
else
  SMTP_URL="smtp://$(url_cifrar "$USUARIO"):$(url_cifrar "$CLAVE")@$SERVIDOR:587?requireTLS=true"
fi
unset CLAVE
# FARO_SMTP_URL la leen dos, sin comillas: systemd (EnvironmentFile), que se come las barras invertidas, y el envoltorio
# esme-faro, que no. Con solo estos caracteres los dos leen la misma contraseña; si no, la prueba pasaría con una y el
# servicio arrancaría con otra. url_cifrar ya lo asegura: esto es el cinturón. El motivo no enseña la URL.
SEGURA_RE='^[A-Za-z0-9%._~:@/?=-]+$'
[[ "$SMTP_URL" =~ $SEGURA_RE ]] || falla "la URL del correo ha salido con algún carácter que systemd no leería igual que bash: no he tocado nada."

# Desde aquí se escribe, y todo con umask 077: el nuevo y las copias llevan la contraseña (0600). Primero, lo que haya
# quedado de una vez que se cortó sin recoger (ver la cabecera): así, desde que se ponen los traps, una copia de antes
# que exista es de esta vez, y un corte antes del mv no puede «volver» a una configuración vieja.
umask 077
if [ -e "$ANTES" ] || [ -e "$VUELTA" ]; then
  rm -f -- "$ANTES" "$VUELTA"
  dice "Había una copia faro.env.antes-correo de una vez que se cortó: la borro (faro.env solo tiene configuraciones ya probadas, y la copia podía guardar una contraseña vieja)."
fi

# Lo que no tiene que quedar si esto se corta lo recoge al_salir, que también vuelve a la configuración de antes si
# faro.env ya tiene la nueva y el Faro todavía no ha respondido con ella (mientras exista la copia de antes).
volver() {
  # De golpe: una copia al lado y un mv. Copiar encima de faro.env lo dejaría a medias si se corta a mitad.
  cp -p -- "$ANTES" "$VUELTA" && mv -f -T -- "$VUELTA" "$ENV" && rm -f -- "$ANTES"
}
al_salir() {
  local r=$?
  set +e
  # Lo que queda por hacer no se puede cortar: una segunda señal, o escribir en un ssh que ya se cayó, no lo paran.
  trap '' INT TERM HUP PIPE
  if [ -f "$ANTES" ]; then
    # Si faro.env aún es igual que la copia (cortado antes del mv), no hay nada que volver ni que reiniciar.
    if cmp -s -- "$ANTES" "$ENV"; then
      rm -f -- "$ANTES"
    else
      volver
      systemctl --user restart "$SERVICIO"
      printf 'poner-correo: cortado a mitad: he vuelto a la configuración de antes y he reiniciado el Faro con ella.\n' >&2
    fi
  fi
  rm -f -- "$NUEVO" "$VUELTA"
  exit "$r"
}
trap al_salir EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
trap 'exit 141' PIPE

# La configuración nueva, al lado: faro.env sin el correo de antes (ni su comentario) y con el nuevo. Un grep que no
# puede leer faro.env (2) no puede pasar por «no había nada que quitar» (1): el nuevo saldría sin el resto de la
# configuración y, tras probarse, la borraría.
QUITAR_RE='^(FARO_CORREO|FARO_SMTP_URL|FARO_REMITENTE)=|^# El correo de verdad \(poner-correo\.sh'
nuevo_env() {
  local r=0
  grep -v -E "$QUITAR_RE" "$ENV" || r=$?
  [ "$r" -le 1 ] || return 1
  printf '%s\n' "# El correo de verdad (poner-correo.sh, $(date +%Y-%m-%d)): $USUARIO por $SERVIDOR:$PUERTO" \
    'FARO_CORREO=smtp' "FARO_SMTP_URL=$SMTP_URL" "FARO_REMITENTE=\"$NOMBRE <$USUARIO>\""
}
nuevo_env > "$NUEVO" || falla "no he podido preparar la configuración nueva a partir de $ENV: no he tocado nada."
unset SMTP_URL

dice "Mando un correo de prueba a $PRUEBA con la configuración nueva (faro.env sigue como estaba)…"
if ! FARO_ENV="$NUEVO" "$FARO" probar-correo --correo "$PRUEBA"; then
  # El nuevo lo borra al_salir; faro.env no se ha tocado.
  falla "el correo de prueba no salió: no he tocado faro.env (el Faro sigue como estaba). Mira el motivo de arriba."
fi

dice "Reinicio el Faro con el correo nuevo…"
cp -p -- "$ENV" "$ANTES"
mv -f -T -- "$NUEVO" "$ENV"

responde() { curl -fsS -o /dev/null --max-time 3 "http://127.0.0.1:$PUERTO_FARO/.well-known/jwks.json" 2>/dev/null; }
espera() {
  local _
  for _ in $(seq 40); do
    if systemctl --user is-active --quiet "$SERVICIO" && responde; then return 0; fi
    sleep 0.5
  done
  return 1
}
if ! systemctl --user restart "$SERVICIO" || ! espera; then
  volver
  systemctl --user restart "$SERVICIO" || true
  if espera; then
    falla "el Faro no arrancó con el correo nuevo: lo he vuelto a arrancar con la configuración de antes. Mira: journalctl --user -u $SERVICIO -n 50"
  fi
  falla "el Faro no arranca, tampoco con la configuración de antes: journalctl --user -u $SERVICIO -n 50"
fi

# Hecho: la copia de antes (con la contraseña vieja, si la había) se va, y sin ella una señal ya no vuelve atrás. Se
# borra antes de quitar los traps: si el ssh se ha caído, el «Listo» de abajo mata el script por SIGPIPE sin pasar por
# al_salir.
rm -f -- "$ANTES"
trap - INT TERM HUP PIPE
dice "Listo: el Faro manda el correo de verdad desde «$NOMBRE <$USUARIO>», por $SERVIDOR:$PUERTO."
