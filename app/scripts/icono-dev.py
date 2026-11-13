# El icono de Esme Dev: el mismo de Esme (resources/esme.png, que sale de scripts/icono.ts) con una marca ámbar «DEV»
# abajo a la derecha y el filo del mismo color. Así, con las dos instaladas, se distinguen de un vistazo en el dock, la
# barra de tareas y el selector de ventanas. Uso (desde app/): python3 scripts/icono-dev.py → resources/esme-dev.png
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

RAIZ = Path(__file__).resolve().parent.parent
AMBAR, TINTA = (245, 177, 76, 255), (17, 20, 27, 255)
# Fuentes en negrita que suele haber; si no hay ninguna, la de Pillow (más fea, pero dice lo mismo).
FUENTES = ['/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf', '/usr/share/fonts/opentype/inter/Inter-Bold.otf',
           '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/Library/Fonts/Arial Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf']


def fuente(tam: int):
    for f in FUENTES:
        if Path(f).exists():
            return ImageFont.truetype(f, tam)
    return ImageFont.load_default(size=tam)


def main() -> None:
    base = Image.open(RAIZ / 'resources' / 'esme.png').convert('RGBA')
    lienzo = Image.new('RGBA', base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(lienzo)
    # el filo del icono, en ámbar (el de Esme es la luz verde-agua, casi invisible)
    d.rounded_rectangle((21, 21, 491, 491), radius=107, outline=(245, 177, 76, 150), width=4)
    # la pastilla «DEV»: abajo a la derecha, donde el dibujo de la Señal deja sitio
    caja = (300, 404, 470, 468)
    d.rounded_rectangle(caja, radius=32, fill=AMBAR)
    letra = fuente(40)
    x0, y0, x1, y1 = d.textbbox((0, 0), 'DEV', font=letra)
    cx, cy = (caja[0] + caja[2]) / 2, (caja[1] + caja[3]) / 2
    d.text((cx - (x1 - x0) / 2 - x0, cy - (y1 - y0) / 2 - y0), 'DEV', font=letra, fill=TINTA)
    Image.alpha_composite(base, lienzo).save(RAIZ / 'resources' / 'esme-dev.png', optimize=True)
    print('icono de Esme Dev listo')


if __name__ == '__main__':
    main()
