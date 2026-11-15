#!/bin/sh
# Uso: scripts/captura.sh SALIDA.png ANCHO ALTO ESCALA "consulta" [claro|oscuro]
# Captura salida/ficha.local.html con Chrome sin ventana.
AQUI="$(cd "$(dirname "$0")/.." && pwd)"
PERFIL="${PERFIL_CAPTURAS:-/tmp/perfil-ficha}"
TEMA=""
[ "$6" = "oscuro" ] && TEMA="--force-dark-mode --blink-settings=preferredColorScheme=0"
[ "$6" = "claro" ] && TEMA="--blink-settings=preferredColorScheme=1"
timeout 90 google-chrome --headless=new --no-sandbox --hide-scrollbars --user-data-dir="$PERFIL" \
  --force-device-scale-factor="$4" --window-size="$2,$3" --virtual-time-budget=9000 $TEMA \
  --screenshot="$1" "file://$AQUI/salida/ficha.local.html?$5" >/dev/null 2>&1
ls -la "$1" | awk '{print $5, $NF}'
