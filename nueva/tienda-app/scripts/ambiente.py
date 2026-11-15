#!/usr/bin/env python3
"""El color de la cabecera, sacado del icono de verdad.

Por cada app cuyo icono es una imagen llena y con color (ni silueta sobre transparente ni gris), deja en
src/datos/ambiente.json dos miniaturas de 24 x 24 del propio icono, difuminadas y con la luminosidad fijada
(clara para el tema claro, profunda para el oscuro). La ficha las pinta muy ampliadas detrás de la cabecera.

La luminosidad se fija aquí, en OKLCH y sin salirse de la gama (se baja la croma, nunca se gira el matiz:
un icono azul da azul, no cian), y no con modos de mezcla en el navegador. Así el texto de encima tiene el
contraste garantizado con cualquier icono y en cualquier navegador (scripts/contraste.mjs, «ambienteFoto»).
Las demás apps usan las manchas del matiz (src/index.css, .ambiente).
Necesita ImageMagick (`convert`). Uso: python3 scripts/ambiente.py   (después de scripts/tintes.py)
"""
import base64, json, math, os, subprocess, tempfile

AQUI = os.path.dirname(os.path.abspath(__file__))
DATOS = os.path.join(AQUI, "..", "src", "datos")
N = 24
# nombre, fondo para las transparencias, luminosidad OKLCH, cuánto se aviva la croma antes de ajustarla a la gama
VARIANTES = (("claro", "white", 0.85, 1.6), ("oscuro", "black", 0.34, 1.3))


def lin(u):
    u /= 255.0
    return u / 12.92 if u <= 0.04045 else ((u + 0.055) / 1.055) ** 2.4


def gam(v):
    v = min(1.0, max(0.0, v))
    return round(255 * (12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055))


def a_oklab(r, g, b):
    r, g, b = lin(r), lin(g), lin(b)
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)


def de_oklab(L, a, b):
    l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    return (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)


def pixel(r, g, b, luz, aviva):
    """El mismo matiz, con la luminosidad pedida y toda la croma que quepa en la gama."""
    _, a, bb = a_oklab(r, g, b)
    c0 = math.hypot(a, bb)
    if c0 < 1e-4:
        return bytes(gam(v) for v in de_oklab(luz, 0, 0))
    ua, ub = a / c0, bb / c0
    dentro = lambda c: all(-1e-4 <= v <= 1 + 1e-4 for v in de_oklab(luz, ua * c, ub * c))
    c = c0 * aviva
    if not dentro(c):
        lo, hi = 0.0, c
        for _ in range(18):
            mid = (lo + hi) / 2
            if dentro(mid):
                lo = mid
            else:
                hi = mid
        c = lo
    return bytes(gam(v) for v in de_oklab(luz, ua * c, ub * c))


def miniatura(ruta, fondo, luz, aviva):
    p = subprocess.run(["convert", ruta, "-background", fondo, "-alpha", "remove", "-alpha", "off", "-resize", f"{N}x{N}!",
                        "-blur", "0x3.5", "-depth", "8", "rgb:-"], capture_output=True, timeout=30)
    if p.returncode != 0 or len(p.stdout) != N * N * 3:
        return None
    d = p.stdout
    ppm = b"P6\n%d %d\n255\n" % (N, N) + b"".join(pixel(d[i], d[i + 1], d[i + 2], luz, aviva) for i in range(0, len(d), 3))
    q = subprocess.run(["convert", "ppm:-", "-quality", "90", "jpg:-"], input=ppm, capture_output=True, timeout=30)
    return q.stdout if q.returncode == 0 and q.stdout else None


def main():
    fichas = json.load(open(os.path.join(DATOS, "fichas.json")))
    tintes = json.load(open(os.path.join(DATOS, "tintes.json")))
    salida = {}
    for app in fichas["apps"]:
        icono, tinte = app.get("icono"), tintes.get(app["id"], {})
        if not icono or tinte.get("logo") or tinte.get("c", 0) < 0.25:
            continue
        cab, _, datos = icono.partition(",")
        with tempfile.NamedTemporaryFile(suffix=".svg" if "svg" in cab else ".png", delete=False) as f:
            f.write(base64.b64decode(datos))
        try:
            par = {}
            for nombre, fondo, luz, aviva in VARIANTES:
                m = miniatura(f.name, fondo, luz, aviva)
                if m:
                    par[nombre] = "data:image/jpeg;base64," + base64.b64encode(m).decode()
            if len(par) == 2:
                salida[app["id"]] = par
        finally:
            os.unlink(f.name)
    with open(os.path.join(DATOS, "ambiente.json"), "w") as f:
        json.dump(salida, f, separators=(",", ":"), sort_keys=True)
    print(len(salida), "apps con ambiente propio;", os.path.getsize(os.path.join(DATOS, "ambiente.json")), "bytes")


main()
