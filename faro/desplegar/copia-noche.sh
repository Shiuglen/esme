#!/usr/bin/env bash
# La copia de cada noche del Faro, la que lanza esme-faro-copia.timer.
#
#   diarias/<fecha>/   la base (sin la llave privada de los tokens), el secreto y las llaves de versiones
#                      (`faro copia --sin-ficheros`): pocos MB cada una
#   ficheros/          los instaladores, una sola vez: se guardan por su sha512 y no cambian nunca, así que
#                      copiarlos cada noche (cientos de MB por versión) llenaría el disco sin guardar nada nuevo
#
# Se quedan las 14 últimas y, de las de antes, la última de cada semana hasta 8 semanas.
# Solo cuentan como copias las carpetas con su copia.json (la copia lo escribe al final, ya comprobada).
# Restaurar: para el Faro, copia faro.db y secreto de una diaria y ficheros/ a la carpeta de datos (0600 y 0700),
# llaves-versiones.pem a donde la lea faro.env (FARO_LLAVES_VERSIONES; si no la pone, la carpeta de datos), y arráncalo.
set -euo pipefail

COPIAS="${ESME_COPIAS:-/var/backups/esme-faro}"
DATOS="${FARO_DATOS:-/srv/esme-faro}"
FARO="${ESME_FARO:-/usr/local/bin/esme-faro}"
DIARIAS=14
SEMANAS=8
AHORA="$(date +%Y-%m-%d-%H%M%S)"
FICHEROS="$COPIAS/ficheros"
# Los instaladores ya comprobados contra su nombre (fuera de ficheros/, que es lo que se restaura).
COMPROBADOS="$COPIAS/ficheros.comprobados"

mkdir -p "$COPIAS/diarias" "$FICHEROS"
"$FARO" copia --a "$COPIAS/diarias/$AHORA" --sin-ficheros

# Los instaladores, cada uno una vez. Se copia a un temporal de la misma carpeta, se comprueba contra su nombre (que es
# su sha512), se lleva al disco y solo entonces toma el nombre: una copia cortada (el disco lleno, un apagado a media
# copia) no deja nunca un instalador a medias con su nombre, que las noches siguientes darían por copiado. Los que ya
# están se miran cada noche por su tamaño y una vez por su sha512: los de antes de esto se copiaban sin comprobar.
# Uno que no se puede copiar no para a los demás; la noche acaba fallando y lo dice.
sha512() { sha512sum < "$1" | cut -d' ' -f1; }
rm -f -- "$FICHEROS"/.parcial-*
fallidos=0
if [ -d "$DATOS/ficheros" ]; then
  for f in "$DATOS/ficheros"/*; do
    n="${f##*/}"
    [[ -f "$f" && "$n" =~ ^[0-9a-f]{128}$ ]] || continue
    copia="$FICHEROS/$n"
    if [ -f "$copia" ] && [ "$(stat -c %s -- "$copia")" = "$(stat -c %s -- "$f")" ]; then
      grep -qxF -- "$n" "$COMPROBADOS" 2>/dev/null && continue
      if [ "$(sha512 "$copia")" = "$n" ]; then sync -- "$copia"; echo "$n" >> "$COMPROBADOS"; continue; fi
    fi
    parcial="$FICHEROS/.parcial-$n"
    if ! cp -a -- "$f" "$parcial" || [ "$(sha512 "$parcial")" != "$n" ] || ! sync -- "$parcial"; then
      rm -f -- "$parcial"
      echo "El instalador $n no se pudo copiar entero (o no casa con su nombre): no se guarda." >&2
      fallidos=$((fallidos + 1)); continue
    fi
    mv -f -T -- "$parcial" "$copia"
    sync -- "$FICHEROS"
    grep -qxF -- "$n" "$COMPROBADOS" 2>/dev/null || echo "$n" >> "$COMPROBADOS"
  done
fi

# Qué cuenta como copia: solo las carpetas con su copia.json, que la copia escribe al final, ya comprobada. Las demás
# son copias que fallaron o se cortaron (un error de E/S, un apagado): no ocupan el sitio de una diaria ni pueden
# quedarse como la de su semana, que dejaría fuera a las buenas. Se borran pasado un día; hasta entonces dicen qué pasó.
hace_un_dia="$(date -d "${AHORA:0:10} ${AHORA:11:2}:${AHORA:13:2}:${AHORA:15:2} 1 day ago" +%Y-%m-%d-%H%M%S)"
todas=()
while IFS= read -r d; do
  if [ -s "$COPIAS/diarias/$d/copia.json" ]; then todas+=("$d")
  elif [[ "$d" < "$hace_un_dia" ]]; then rm -rf -- "${COPIAS:?}/diarias/$d"; fi
done < <(find "$COPIAS/diarias" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' | sort)

# Qué se queda: las DIARIAS últimas y la última de cada una de las SEMANAS semanas más recientes.
declare -A ultima_de_semana=()
for d in "${todas[@]}"; do ultima_de_semana["$(date -d "${d:0:10}" +%G-%V)"]="$d"; done
mapfile -t quedan < <({ printf '%s\n' "${todas[@]}" | tail -n "$DIARIAS"; printf '%s\n' "${ultima_de_semana[@]}" | sort | tail -n "$SEMANAS"; } | sort -u)
# Sin tuberías aquí: con pipefail, un `printf … | grep -q` sale con 141 si grep acaba antes de que printf termine de
# escribir, y la copia se daba por «no se queda» y se borraba aunque fuera de las buenas.
declare -A se_queda=()
for d in "${quedan[@]}"; do
  if [ -n "$d" ]; then se_queda["$d"]=1; fi
done
for d in "${todas[@]}"; do
  if [ -z "${se_queda[$d]:-}" ]; then rm -rf -- "${COPIAS:?}/diarias/$d"; fi
done

if [ "$fallidos" -gt 0 ]; then echo "$fallidos instalador(es) sin copia esta noche." >&2; exit 1; fi
