#!/usr/bin/env bash
# Lanzador de ESME — abre la app de escritorio.
# Este script es el que ejecuta el icono ESME del menú de aplicaciones (~/.local/share/applications/esme.desktop).
# Registro de cada arranque: ~/.esme-escritorio.log
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/app" || exit 1

ELECTRON_FLAGS=()
if [ "$(uname -s)" = "Linux" ]; then
  if [ -n "${ESME_ELECTRON_FLAGS+x}" ]; then
    # Permite sobreescribir o vaciar los flags de Electron en Linux (p. ej. ESME_ELECTRON_FLAGS="")
    read -r -a ELECTRON_FLAGS <<< "$ESME_ELECTRON_FLAGS"
  else
    # Por defecto en Linux: x11 estable en GNOME/Wayland; no-sandbox evita bloqueos de Chromium sin setuid.
    ELECTRON_FLAGS=(--ozone-platform=x11 --no-sandbox)
  fi
fi

exec ./node_modules/.bin/electron . "${ELECTRON_FLAGS[@]}" "$@" > "$HOME/.esme-escritorio.log" 2>&1
