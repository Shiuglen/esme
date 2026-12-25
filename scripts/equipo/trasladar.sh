#!/usr/bin/env bash
# Lleva la mente de equipo de un servidor a otro sin perder nada (recuerdos, miembros, el token del dueño).
#
#   scripts/equipo/trasladar.sh user@198.51.100.10 user@nuevo.example.com --direccion https://equipo.example.com [--llave f]
#
# 1) monta el cerebro en el nuevo (desplegar.sh), 2) para el viejo, 3) copia /srv/esme-equipo,
# 4) arranca el nuevo con la dirección nueva. Los miembros conservan sus tokens: sólo cambia la
# dirección, así que cada uno vuelve a pegar una invitación nueva o se actualiza la dirección.
set -euo pipefail
VIEJO="${1:?uso: trasladar.sh viejo nuevo --direccion url [--llave f]}"; NUEVO="${2:?}"; shift 2
LLAVE=""; DIRECCION=""
while [ $# -gt 0 ]; do case "$1" in --llave) LLAVE="$2"; shift 2 ;; --direccion) DIRECCION="$2"; shift 2 ;; *) exit 2 ;; esac; done
[ -n "$DIRECCION" ] || { echo "falta --direccion" >&2; exit 2; }
SSH=(ssh); [ -n "$LLAVE" ] && SSH+=(-i "$LLAVE")
AQUI="$(dirname "$0")"
"$AQUI/desplegar.sh" "$NUEVO" ${LLAVE:+--llave "$LLAVE"} --direccion "$DIRECCION"
"${SSH[@]}" "$NUEVO" 'sudo systemctl stop esme-equipo'
"${SSH[@]}" "$VIEJO" 'sudo systemctl stop esme-equipo && sudo tar -C /srv -czf - esme-equipo' | "${SSH[@]}" "$NUEVO" 'sudo tar -C /srv -xzf - && sudo chown -R esme:esme /srv/esme-equipo'
D64="$(printf '%s' "$DIRECCION" | base64 -w0)"
"${SSH[@]}" "$NUEVO" "D64='$D64' sudo -E /opt/esme-equipo/venv/bin/python -c 'import base64,json,os;p=\"/srv/esme-equipo/config.json\";c=json.load(open(p));c[\"equipo_url\"]=base64.b64decode(os.environ[\"D64\"]).decode();json.dump(c,open(p,\"w\"))' && sudo systemctl start esme-equipo"
echo "Trasladada. El viejo queda parado (no borrado) por si hace falta volver."
