#!/usr/bin/env bash
# La copia de cada noche del Faro, la que lanza esme-faro-copia.timer.
#
#   diarias/<fecha>/   la base (sin la llave privada de los tokens), el secreto y las llaves de versiones
#                      (`faro copia --sin-ficheros`): pocos MB cada una
#   ficheros/          los instaladores, una sola vez: se guardan por su sha512 y no cambian nunca, así que
#                      copiarlos cada noche (cientos de MB por versión) llenaría el disco sin guardar nada nuevo
#
# Se quedan las 14 últimas y, de las de antes, la última de cada semana hasta 8 semanas.
# Restaurar: para el Faro, copia faro.db, secreto y llaves-versiones.pem de una diaria y ficheros/ a la carpeta de
# datos (0600 y 0700), y arráncalo.
set -euo pipefail

COPIAS="${ESME_COPIAS:-/var/backups/esme-faro}"
DATOS="${FARO_DATOS:-/srv/esme-faro}"
FARO="${ESME_FARO:-/usr/local/bin/esme-faro}"
DIARIAS=14
SEMANAS=8

mkdir -p "$COPIAS/diarias" "$COPIAS/ficheros"
"$FARO" copia --a "$COPIAS/diarias/$(date +%Y-%m-%d-%H%M%S)" --sin-ficheros

# Los instaladores: solo los que aún no están; los que ya están no se tocan.
if [ -d "$DATOS/ficheros" ]; then
  for f in "$DATOS/ficheros"/*; do
    if [ -e "$f" ] && [ ! -e "$COPIAS/ficheros/${f##*/}" ]; then cp -a -- "$f" "$COPIAS/ficheros/"; fi
  done
fi

# Qué se queda: las DIARIAS últimas y la última de cada una de las SEMANAS semanas más recientes.
mapfile -t todas < <(find "$COPIAS/diarias" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' | sort)
declare -A ultima_de_semana=()
for d in "${todas[@]}"; do ultima_de_semana["$(date -d "${d:0:10}" +%G-%V)"]="$d"; done
mapfile -t quedan < <({ printf '%s\n' "${todas[@]}" | tail -n "$DIARIAS"; printf '%s\n' "${ultima_de_semana[@]}" | sort | tail -n "$SEMANAS"; } | sort -u)
for d in "${todas[@]}"; do
  if ! printf '%s\n' "${quedan[@]}" | grep -qxF -- "$d"; then rm -rf -- "${COPIAS:?}/diarias/$d"; fi
done
