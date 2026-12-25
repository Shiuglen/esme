#!/bin/sh
# Icono NEUTRO y PENDIENTE de la marca nueva (nueva/marca): la palabra «esme» en Geist SemiBold (licencia OFL, assets/fuentes) sobre fondo oscuro.
# El concepto A del logo se descartó en el diseño inicial. Genera assets/icon.png (1024, sin transparencia), favicon, icono-ios/* y el de Xcode.
set -e
cd "$(dirname "$0")/.."
FUENTE=assets/fuentes/Geist-SemiBold-latin.ttf
magick -size 1024x1024 xc:'#0B1220' -font "$FUENTE" -pointsize 360 -kerning -8 -fill '#EEF2F8' -gravity center -annotate +0-30 'esme' -alpha off -depth 8 -strip assets/icon.png
for n in 20 29 40 58 60 76 80 87 120 152 167 180 1024; do
  magick assets/icon.png -filter Lanczos -resize ${n}x${n} -alpha off -depth 8 -strip assets/icono-ios/icono-$n.png
done
magick assets/icon.png -filter Lanczos -resize 48x48 -alpha off -depth 8 -strip assets/favicon.png
cp assets/icon.png ios/Esme/Images.xcassets/AppIcon.appiconset/App-Icon-1024x1024@1x.png
# Pantalla de arranque: la misma palabra sobre transparente, en tinta para el claro y en blanco para el oscuro (así no hay fogonazo oscuro en modo claro).
magick -size 1024x1024 xc:none -font "$FUENTE" -pointsize 360 -kerning -8 -fill '#0B1220' -gravity center -annotate +0-30 'esme' -depth 8 -strip assets/splash-claro.png
magick -size 1024x1024 xc:none -font "$FUENTE" -pointsize 360 -kerning -8 -fill '#EEF2F8' -gravity center -annotate +0-30 'esme' -depth 8 -strip assets/splash-oscuro.png
