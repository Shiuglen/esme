#!/usr/bin/env bash
# Trae a otra máquina (el PC del creador) las copias de cada noche del Faro: la copia fuera del servidor. La lanza el
# temporizador esme-faro-traer.timer que monta desde-tu-pc.sh; se puede lanzar a mano.
#
#   traer-copias.sh --desde ubuntu@100.64.0.7 --a ~/.local/share/esme-faro/copias-del-servidor \
#                   [--remoto .local/share/esme-faro/copias] [--llave ~/.ssh/id] \
#                   [--proxy-command 'tailscale --socket=… nc %h %p'] [--alias-llave 198.51.100.10] \
#                   [--quedan 30] [--semanas 12]
#   traer-copias.sh --solo-mirar --a ~/.local/share/esme-faro/copias-del-servidor
#
#   --desde          usuario@máquina por ssh, o una carpeta de este equipo (la de copias, para las pruebas)
#   --a              la carpeta de este equipo donde se guardan las copias
#   --remoto         la carpeta de copias en el servidor (la de copia-noche.sh), relativa a su HOME
#   --llave          la llave de ssh con la que se entra en el servidor
#   --proxy-command  cómo llega ssh al servidor: va tal cual, como un solo argumento, a «-o ProxyCommand=…» (también en
#                    el ssh de rsync); no puede llevar comillas simples
#   --alias-llave    con qué nombre está la llave del servidor en known_hosts (si se entra por otra dirección)
#   --quedan         cuántas diarias, las más nuevas, se quedan aquí (por defecto 30)
#   --semanas        además, de cuántas semanas (las más recientes) se queda aquí la diaria más nueva de cada una
#                    (por defecto 12)
#   --solo-mirar     no va a ningún sitio (no hace falta --desde): solo mira cómo está lo de aquí y sale con 75 o 76
#
# Qué diarias trae. El nombre de cada una lo pone el servidor, y un servidor roto o en malas manos no puede echar de
# aquí, con los nombres que elige, las copias buenas que ya hay:
#   - Solo las que tienen el nombre de siempre (AAAA-MM-DD-HHMMSS), con una fecha y una hora que existen y que no son del
#     futuro: como mucho un día por delante de ahora, porque el servidor puede ir en otra zona.
#   - Solo las posteriores a la más nueva de aquí. Las de antes (las semanales que guarda el servidor, o las que la
#     retención de aquí ya quitó) no se vuelven a traer.
#   - Como mucho 2 de un mismo día (por la fecha de su nombre), contando las que ya hay aquí: copia-noche.sh hace una
#     cada noche, y una a mano cabe.
#   - En orden, y la traída se para en la primera que no llega entera: así esa se vuelve a pedir la vez siguiente (si
#     no, la siguiente más nueva la dejaría atrás para siempre).
#   - Cada una llega a .llegando-<nombre> y solo toma su nombre si su copia.json (leído como JSON) dice el sha256 de su
#     base: una traída cortada no deja nunca una copia a medias con nombre de buena.
#   Una que no vale por su nombre, o que sobra en su día, no se trae y cuenta como «algo raro». También lo es una diaria
#   de aquí con un nombre que no vale (traída antes de que se comprobaran): no se cuenta, ni para el aviso ni para saber
#   qué es posterior, y no se borra sola.
# Los instaladores de ficheros/, cada uno una vez, comprobados contra su nombre (su sha512). Uno que no casa se quita, y
# la siguiente vez se trae otra vez. Uno que ya está aquí no se pisa nunca, aunque cambie en el servidor.
# Qué se queda aquí: las --quedan más nuevas y, además, la más nueva de cada una de las --semanas semanas ISO más
# recientes, como hace copia-noche.sh en el servidor. Lo demás se borra, salvo si esta traída tuvo algo raro o algo que
# falló: una traída sospechosa no quita nunca copias. Lo que se borra en el servidor sigue aquí.
# Solo ficheros normales y con los permisos de aquí (0600 y 0700): un enlace o un permiso que mande el servidor no llega
# nunca a este equipo. Una sola traída a la vez (flock): si ya hay otra en marcha, esta sale con 0 sin hacer nada. Hace
# falta python3, para leer copia.json.
#
# Cómo acaba:
#   0   todo bien
#   1   algo no se trajo bien, había algo raro (en el servidor o aquí), o (llegando al servidor) la última copia de aquí
#       tiene más de 3 días o no hay ninguna: una copia fuera que se ha parado tiene que verse
#   2   los argumentos no valen, o falta python3
#   75  no se llegó al servidor y lo de aquí está al día («inténtalo luego»)
#   76  no se llegó al servidor y lo de aquí está viejo o no hay nada
# Si no llega al servidor, no intenta nada más (ni los instaladores): sale con 75 o 76, nunca con 1. Con --solo-mirar,
# igual: 75 si lo de aquí está al día, 76 si no.
set -euo pipefail
# Los nombres de las diarias se comparan y se ordenan como bytes, sea cual sea el idioma de este equipo.
export LC_ALL=C

DESDE="" A="" REMOTO=".local/share/esme-faro/copias" LLAVE="" PROXY="" ALIAS="" QUEDAN=30 SEMANAS=12 SOLO_MIRAR=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --solo-mirar) SOLO_MIRAR=1; shift; continue ;;
    --desde|--a|--remoto|--llave|--proxy-command|--alias-llave|--quedan|--semanas)
      [ "$#" -ge 2 ] || { echo "traer-copias: a $1 le falta su valor." >&2; exit 2; } ;;
    *) echo "traer-copias: no conozco «$1». Mira la cabecera de este script." >&2; exit 2 ;;
  esac
  case "$1" in
    --desde) DESDE="$2" ;;
    --a) A="$2" ;;
    --remoto) REMOTO="$2" ;;
    --llave) LLAVE="$2" ;;
    --proxy-command) PROXY="$2" ;;
    --alias-llave) ALIAS="$2" ;;
    --quedan) QUEDAN="$2" ;;
    --semanas) SEMANAS="$2" ;;
  esac
  shift 2
done
[ -n "$A" ] || { echo "traer-copias: falta --a (la carpeta de aquí)." >&2; exit 2; }
if [ "$SOLO_MIRAR" = 0 ] && [ -z "$DESDE" ]; then
  echo "traer-copias: falta --desde (o --solo-mirar, para mirar solo lo de aquí)." >&2; exit 2
fi
# Sin ceros delante: bash leería «010» como un número en octal.
[[ "$QUEDAN" =~ ^[1-9][0-9]{0,4}$ ]] || { echo "traer-copias: --quedan tiene que ser un número de 1 a 99999." >&2; exit 2; }
[[ "$SEMANAS" =~ ^(0|[1-9][0-9]{0,4})$ ]] || { echo "traer-copias: --semanas tiene que ser un número de 0 a 99999." >&2; exit 2; }
command -v python3 >/dev/null || { echo "traer-copias: falta python3, que hace falta para leer el copia.json de cada diaria (sudo apt install python3)." >&2; exit 2; }

# Por ssh o en local. En remoto, la carpeta va relativa al HOME del servidor; el nombre de cada cosa se comprueba antes
# de usarlo en una orden (solo las fechas de copia-noche.sh y los sha512 de los instaladores). Todo esto se prepara
# antes de tocar nada aquí: unas opciones que no valen no dejan ni la carpeta.
if [ "$SOLO_MIRAR" = 1 ]; then
  :
elif [[ "$DESDE" == *@* || "$DESDE" == *:* ]] && [ ! -d "$DESDE" ]; then
  SSH=(ssh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15)
  if [ -n "$LLAVE" ]; then SSH+=(-i "$LLAVE" -o IdentitiesOnly=yes); fi
  if [ -n "$PROXY" ]; then SSH+=(-o "ProxyCommand=$PROXY"); fi
  if [ -n "$ALIAS" ]; then SSH+=(-o "HostKeyAlias=$ALIAS"); fi
  ORIGEN="$DESDE:$REMOTO"
  en_origen() { "${SSH[@]}" "$DESDE" "cd $(printf '%q' "$REMOTO") && $1"; }
  # rsync parte -e por los espacios y entiende las comillas (no las barras): cada argumento con espacios o con comillas
  # dobles va entre comillas simples, y uno con comillas simples no se le puede pasar entero.
  e_ssh=""
  for x in "${SSH[@]}"; do
    case "$x" in
      *"'"*) echo "traer-copias: una opción de ssh con comillas simples no se puede pasar entera a rsync: $x" >&2; exit 2 ;;
      *[' "']*) e_ssh+="'$x' " ;;
      *) e_ssh+="$x " ;;
    esac
  done
  RSYNC=(rsync -rt "--chmod=D700,F600" --partial-dir=.rsync-parcial -e "$e_ssh")
else
  ORIGEN="$DESDE"
  en_origen() { (cd "$DESDE" && bash -c "$1"); }
  RSYNC=(rsync -rt "--chmod=D700,F600" --partial-dir=.rsync-parcial)
fi

FECHA_RE='^20[0-9]{2}-[0-9]{2}-[0-9]{2}-[0-9]{6}$'
SHA512_RE='^[0-9a-f]{128}$'
# copia-noche.sh hace una copia cada noche; con una a mano, dos. Más de un mismo día no es una noche normal.
POR_DIA=2
# El futuro empieza un día después de ahora: el servidor pone la fecha en su zona, y ninguna va más de 14 horas por
# delante de UTC.
LIMITE="$(date -u -d '1 day' +%Y-%m-%d-%H%M%S)"

# Por qué no vale el nombre de una diaria (nada si vale). La fecha se lee en UTC: así no hay horas que no existen (las
# del cambio de hora de este equipo, que un servidor en UTC sí usa) y el límite del futuro vale para cualquier zona.
por_que_no_vale() {
  local d="$1" leida
  if ! [[ "$d" =~ $FECHA_RE ]]; then echo "no tiene la forma de las de copia-noche.sh"; return 0; fi
  leida="$(date -u -d "${d:0:10} ${d:11:2}:${d:13:2}:${d:15:2}" +%Y-%m-%d-%H%M%S 2>/dev/null || true)"
  if [ "$leida" != "$d" ]; then echo "no es una fecha y hora reales"; return 0; fi
  if [[ "$d" > "$LIMITE" ]]; then echo "es del futuro"; fi
  return 0
}

# Un nombre que viene del servidor, para enseñarlo sin que lo que traiga dentro (saltos de línea, colores de terminal)
# ensucie el registro.
legible() { local n="${1//[^[:print:]]/?}"; printf '%s' "${n:0:80}"; }

# Las diarias de aquí (las carpetas con nombre de diaria), de la más vieja a la más nueva. Las que tienen un nombre que
# no vale (de antes de comprobarlos: una fecha imposible o del futuro) van aparte, en raras_aqui: no se cuentan, ni para
# el aviso ni para saber qué es posterior, y no se borran solas.
leer_aqui() {
  aqui=() raras_aqui=()
  local d
  [ -d "$A/diarias" ] || return 0
  while IFS= read -r d; do
    [[ "$d" =~ $FECHA_RE ]] || continue
    if [ -n "$(por_que_no_vale "$d")" ]; then raras_aqui+=("$d"); else aqui+=("$d"); fi
  done < <(find "$A/diarias" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' | sort)
}

avisar_raras_aqui() {
  local d
  for d in "${raras_aqui[@]}"; do
    echo "Ojo: aquí hay una diaria, $d, que $(por_que_no_vale "$d"). No se cuenta ni se borra sola: mírala y, si no es buena, bórrala a mano." >&2
  done
}

# Cómo está lo de aquí: cuántas diarias hay y si la última es de hace más de 3 días o no hay ninguna (una copia fuera que
# se ha parado). Se mira el nombre de la más nueva: ninguna de las que se cuentan es del futuro.
# $1: lo que se dice antes (lo traído); $2: lo que se dice después de la fecha de una última vieja.
mirar_aqui() {
  local total="${#aqui[@]}"
  ultima="" vieja=0
  if [ "$total" -gt 0 ]; then ultima="${aqui[$total - 1]}"; fi
  echo "$1Aquí hay $total diarias${ultima:+; la última, de ${ultima:0:10}}."
  if [ -z "$ultima" ]; then
    echo "Ojo: aquí todavía no hay ninguna copia." >&2; vieja=1
  elif [[ "${ultima:0:10}" < "$(date -d '3 days ago' +%Y-%m-%d)" ]]; then
    echo "Ojo: la última copia de aquí es del ${ultima:0:10}. $2" >&2; vieja=1
  fi
}
NO_LLEGO="Y esta vez no se ha podido llegar al servidor para traer las nuevas."

if [ "$SOLO_MIRAR" = 1 ]; then
  leer_aqui
  avisar_raras_aqui
  mirar_aqui "" "$NO_LLEGO"
  if [ "$vieja" = 1 ]; then exit 76; fi
  exit 75
fi

umask 077
mkdir -p "$A/diarias" "$A/ficheros"
chmod 700 "$A" "$A/diarias" "$A/ficheros"
exec 9> "$A/.traer.lock"
if ! flock -n 9; then echo "Ya hay otra traída en marcha: esta no hace nada."; exit 0; fi

# Lo que quedó de una traída cortada (nadie más escribe aquí: flock).
rm -rf -- "${A:?}"/diarias/.llegando-*

leer_aqui
avisar_raras_aqui
raros="${#raras_aqui[@]}" fallidas=0 nuevas=0 instaladores=0 inalcanzable=0

# El sha256 que dice el copia.json de una diaria (nada si no lo dice bien). Con un lector de JSON de verdad: lo escribe
# `faro copia` con JSON.stringify, y cómo vaya sangrado no es asunto de esta traída; solo vale el sha256 de arriba del
# todo. python3 -I no lee nada de la carpeta de trabajo ni del entorno, y el fichero llega como argumento: nada de lo
# traído se ejecuta. Más de 1 MiB no es un copia.json.
sha256_de() {
  python3 -I -c '
import json, re, sys
try:
    with open(sys.argv[1], "rb") as f:
        texto = f.read(1048577)
    if len(texto) > 1048576:
        sys.exit(1)
    copia = json.loads(texto)
except Exception:
    sys.exit(1)
sha = copia.get("sha256") if isinstance(copia, dict) else None
if isinstance(sha, str) and re.fullmatch("[0-9a-f]{64}", sha):
    print(sha)
' "$1"
}

# Las diarias de allí. Si no se llega (el PC sin red, el servidor apagado), no se intenta nada más, pero se mira igual
# cómo está lo de aquí: no llegar una vez es normal en un portátil (75, «inténtalo luego»); una copia de aquí que se
# queda vieja, no (76). La orden va entre comillas simples a propósito: la expande el shell de allí, no este.
# shellcheck disable=SC2016
if ! listado="$(en_origen 'for d in diarias/20*; do if [ -s "$d/copia.json" ]; then echo "${d#diarias/}"; fi; done')"; then
  echo "traer-copias: no llego a las copias de $ORIGEN (¿está encendido y en la red?). Se intentará la próxima vez." >&2
  inalcanzable=1 listado=""
fi

if [ "$inalcanzable" = 0 ]; then
  # Cuántas hay aquí de cada día, y la más nueva: solo se piden las de después.
  declare -A del_dia=()
  for d in "${aqui[@]}"; do del_dia["${d:0:10}"]=$(( ${del_dia["${d:0:10}"]:-0} + 1 )); done
  mas_nueva=""
  if [ "${#aqui[@]}" -gt 0 ]; then mas_nueva="${aqui[${#aqui[@]} - 1]}"; fi
  # El orden lo pone este lado: el del servidor depende de su idioma.
  mapfile -t ofrecidas < <(printf '%s\n' "$listado" | sort -u)
  for d in "${ofrecidas[@]}"; do
    [ -n "$d" ] || continue
    motivo="$(por_que_no_vale "$d")"
    if [ -n "$motivo" ]; then
      echo "El servidor ofrece una diaria, «$(legible "$d")», que $motivo: no se trae. Mira qué pasa allí." >&2
      raros=$((raros + 1)); continue
    fi
    if [ -n "$mas_nueva" ] && ! [[ "$d" > "$mas_nueva" ]]; then continue; fi
    [ ! -e "$A/diarias/$d" ] || continue
    dia="${d:0:10}"
    if [ "${del_dia[$dia]:-0}" -ge "$POR_DIA" ]; then
      echo "El servidor ofrece más copias del $dia de las que hace ($POR_DIA al día como mucho): la $d no se trae. Mira qué pasa allí." >&2
      raros=$((raros + 1)); continue
    fi
    llegando="$A/diarias/.llegando-$d"
    if ! "${RSYNC[@]}" "$ORIGEN/diarias/$d/" "$llegando/"; then
      echo "La diaria $d no se pudo traer: se intentará la próxima vez. Las de después esperan a que llegue ella." >&2
      rm -rf -- "$llegando"; fallidas=$((fallidas + 1)); break
    fi
    dice_sha="$(sha256_de "$llegando/copia.json" 2>/dev/null || true)"
    es_sha="$(sha256sum < "$llegando/faro.db" 2>/dev/null || true)"
    if [ -z "$dice_sha" ] || [ "${es_sha%% *}" != "$dice_sha" ]; then
      echo "La diaria $d llegó, pero su base no casa con su copia.json: no se guarda." \
        "Se volverá a pedir la próxima vez, y las de después esperan a que llegue ella." >&2
      rm -rf -- "$llegando"; fallidas=$((fallidas + 1)); break
    fi
    sync -- "$llegando"/* 2>/dev/null || true
    mv -T -- "$llegando" "$A/diarias/$d"
    sync -- "$A/diarias" 2>/dev/null || true
    del_dia["$dia"]=$(( ${del_dia[$dia]:-0} + 1 ))
    nuevas=$((nuevas + 1))
  done

  # Los instaladores: rsync no trae los que ya están (--ignore-existing: lo de aquí no se pisa) y escribe cada uno con
  # otro nombre hasta tenerlo entero. Después se comprueba contra su nombre todo fichero que no esté tal cual se
  # comprobó: el registro guarda, con el nombre, el inodo, el tamaño y el ctime del fichero comprobado. Uno que se borró
  # aquí y vuelve a llegar es otro fichero (otro ctime, aunque el sistema repita el número de inodo) y se comprueba otra
  # vez. Las líneas de antes (solo el nombre) no casan con ninguno: esos se comprueban una vez más.
  COMPROBADOS="$A/ficheros.comprobados"
  hay_ficheros=""
  if ! hay_ficheros="$(en_origen 'if [ -d ficheros ]; then echo si; fi')"; then
    echo "No llego a los instaladores de $ORIGEN: se intentará la próxima vez." >&2
    hay_ficheros="" fallidas=$((fallidas + 1))
  fi
  if [ "$hay_ficheros" = si ]; then
    if ! "${RSYNC[@]}" --ignore-existing --exclude='.*' --exclude='*/' "$ORIGEN/ficheros/" "$A/ficheros/"; then
      echo "Los instaladores no se trajeron enteros: se intentará la próxima vez." >&2
      fallidas=$((fallidas + 1))
    fi
    declare -A comprobado=()
    if [ -f "$COMPROBADOS" ]; then
      while read -r n ficha; do if [ -n "$n" ]; then comprobado["$n"]="$ficha"; fi; done < "$COMPROBADOS"
    fi
    registro=()
    for f in "$A/ficheros"/*; do
      n="${f##*/}"
      [ -f "$f" ] || continue
      if ! [[ "$n" =~ $SHA512_RE ]]; then echo "En ficheros/ llegó «$(legible "$n")», que no es un instalador: se quita." >&2; rm -f -- "$f"; continue; fi
      ficha="$(stat -c '%i %s %.9Z' -- "$f")"
      if [ "${comprobado[$n]:-}" = "$ficha" ]; then registro+=("$n $ficha"); continue; fi
      es="$(sha512sum < "$f")"
      if [ "${es%% *}" = "$n" ]; then
        registro+=("$n $ficha")
        if [ -z "${comprobado[$n]+si}" ]; then instaladores=$((instaladores + 1)); fi
      else
        echo "El instalador $n llegó roto: se quita y se traerá otra vez." >&2
        rm -f -- "$f"; fallidas=$((fallidas + 1))
      fi
    done
    # El registro nuevo es justo lo comprobado que sigue aquí; se cambia de una vez, para que un corte no lo deje a medias.
    if [ "${#registro[@]}" -gt 0 ]; then printf '%s\n' "${registro[@]}" > "$COMPROBADOS.nuevo"; else : > "$COMPROBADOS.nuevo"; fi
    mv -f -- "$COMPROBADOS.nuevo" "$COMPROBADOS"
  fi

  # Qué se queda aquí: las QUEDAN más nuevas y la más nueva de cada una de las SEMANAS semanas ISO más recientes que
  # tienen alguna (como en copia-noche.sh; las semanas se leen en UTC, como los nombres). Así unas cuantas traídas malas
  # seguidas no se llevan todo. Solo si esta traída no tuvo nada raro ni nada que fallara.
  if [ "$raros" -gt 0 ] || [ "$fallidas" -gt 0 ]; then
    echo "Esta traída ha tenido algo raro o algo que falló: no se borra ninguna copia de aquí." >&2
  else
    leer_aqui
    declare -A se_queda=() de_semana=()
    total="${#aqui[@]}"
    for ((i = total > QUEDAN ? total - QUEDAN : 0; i < total; i++)); do se_queda["${aqui[$i]}"]=1; done
    for d in "${aqui[@]}"; do de_semana["$(date -u -d "${d:0:10}" +%G-%V)"]="$d"; done
    semanales=()
    if [ "${#de_semana[@]}" -gt 0 ]; then mapfile -t semanales < <(printf '%s\n' "${de_semana[@]}" | sort); fi
    hay="${#semanales[@]}"
    for ((i = hay > SEMANAS ? hay - SEMANAS : 0; i < hay; i++)); do se_queda["${semanales[$i]}"]=1; done
    for d in "${aqui[@]}"; do
      if [ -z "${se_queda[$d]:-}" ]; then rm -rf -- "${A:?}/diarias/$d"; fi
    done
  fi
fi

leer_aqui
if [ "$inalcanzable" = 1 ]; then
  mirar_aqui "Traídas 0 diarias y 0 instaladores nuevos. " "$NO_LLEGO"
  if [ "$vieja" = 1 ]; then exit 76; fi
  exit 75
fi
mirar_aqui "Traídas $nuevas diarias y $instaladores instaladores nuevos. " "¿Se está haciendo la copia de cada noche en el servidor?"
if [ "$fallidas" -gt 0 ]; then echo "$fallidas cosas no se trajeron bien esta vez." >&2; fi
if [ "$raros" -gt 0 ]; then echo "$raros cosas raras esta vez (mira los mensajes de arriba)." >&2; fi
if [ "$fallidas" -gt 0 ] || [ "$raros" -gt 0 ] || [ "$vieja" = 1 ]; then exit 1; fi
exit 0
