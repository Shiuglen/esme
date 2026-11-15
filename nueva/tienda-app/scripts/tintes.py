#!/usr/bin/env python3
"""Lee el color de cada icono real (los que trae cada paquete) y lo deja en src/datos/tintes.json.

Por app con icono: h (matiz OKLCH principal, 0-360), h2 y h3 (los otros dos colores que más pesan
en el icono, o vecinos del principal si es de un solo color), c (fuerza 0-1), logo (true si el icono es una silueta
sobre transparente y necesita una placa debajo), claro (true si esa silueta es clara).
Se hace una vez al preparar los datos para que la ficha tenga su color desde el primer fotograma.
Necesita ImageMagick (`convert`). Uso: python3 scripts/tintes.py
"""
import base64, json, math, os, subprocess, sys, tempfile

AQUI = os.path.dirname(os.path.abspath(__file__))
ENTRADA = os.path.join(AQUI, "..", "src", "datos", "fichas.json")
SALIDA = os.path.join(AQUI, "..", "src", "datos", "tintes.json")
N = 32

def lin(u):
    u /= 255.0
    return u / 12.92 if u <= 0.04045 else ((u + 0.055) / 1.055) ** 2.4

def oklab(r, g, b):
    r, g, b = lin(r), lin(g), lin(b)
    l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l, m, s = l ** (1 / 3), m ** (1 / 3), s ** (1 / 3)
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)

def analiza(data_uri):
    cab, cuerpo = data_uri.split(",", 1)
    ext = ".svg" if "svg" in cab else ".png"
    with tempfile.TemporaryDirectory() as d:
        f = os.path.join(d, "icono" + ext)
        with open(f, "wb") as fh:
            fh.write(base64.b64decode(cuerpo))
        r = subprocess.run(["convert", "-background", "none", f + "[0]", "-resize", f"{N}x{N}!", "-depth", "8", "rgba:-"],
                           capture_output=True, timeout=60)
        if r.returncode != 0 or len(r.stdout) < N * N * 4:
            return None
        px = r.stdout[: N * N * 4]
    sa = sb = peso = 0.0
    CUBOS = 24
    hist = [0.0] * CUBOS
    vec = [[0.0, 0.0] for _ in range(CUBOS)]
    suma_l = 0.0
    opacos = vivos = 0
    for i in range(0, len(px), 4):
        R, G, B, A = px[i], px[i + 1], px[i + 2], px[i + 3]
        if A < 48:
            continue
        opacos += 1
        L, a, b = oklab(R, G, B)
        suma_l += L
        c = math.hypot(a, b)
        if c > 0.045:
            vivos += 1
            sa += a * c; sb += b * c; peso += c
            k = int(((math.degrees(math.atan2(b, a)) + 360) % 360) / (360 / CUBOS)) % CUBOS
            hist[k] += c; vec[k][0] += a * c; vec[k][1] += b * c
    if opacos == 0:
        return None
    total = N * N
    # Los colores del icono: picos del reparto de matices (cada pico suma a sus dos vecinos).
    def pico(k):
        va = sum(vec[(k + d) % CUBOS][0] for d in (-1, 0, 1)); vb = sum(vec[(k + d) % CUBOS][1] for d in (-1, 0, 1))
        return (math.degrees(math.atan2(vb, va)) + 360) % 360
    suave = [hist[(k - 1) % CUBOS] + hist[k] + hist[(k + 1) % CUBOS] for k in range(CUBOS)]
    orden = sorted(range(CUBOS), key=lambda k: -suave[k])
    picos = []
    for k in orden:
        if suave[k] <= 0 or (picos and suave[k] < 0.035 * suave[picos[0]]):
            break
        hk = pico(k)
        if all(min(abs(hk - pico(q)), 360 - abs(hk - pico(q))) >= 45 for q in picos):
            picos.append(k)
        if len(picos) == 3:
            break
    matices = [pico(k) for k in picos]
    h = matices[0] if matices else 0.0
    h2 = matices[1] if len(matices) > 1 else (h + 40) % 360
    h3 = matices[2] if len(matices) > 2 else (h - 35) % 360
    croma = math.hypot(sa, sb) / peso if peso else 0.0      # croma media, ponderada y coherente en matiz
    fuerza = min(1.0, croma / 0.12) if vivos / opacos > 0.04 else 0.0
    if fuerza < 0.2:
        fuerza = 0.0
    return {"h": round(h), "h2": round(h2), "h3": round(h3), "colores": len(matices), "c": round(fuerza, 2),
            "logo": (total - opacos) / total > 0.14,
            "claro": suma_l / opacos > 0.72}

def main():
    apps = json.load(open(ENTRADA, encoding="utf-8"))["apps"]
    out, fallos = {}, []
    for a in apps:
        if not a.get("icono"):
            continue
        t = analiza(a["icono"])
        if t is None:
            fallos.append(a["id"]); continue
        out[a["id"]] = t
    json.dump(out, open(SALIDA, "w", encoding="utf-8"), ensure_ascii=False, indent=0, sort_keys=True)
    print(f"{len(out)} iconos leídos; fallos: {fallos}")
    for k in ("ambition-lenses",):
        print(k, out.get(k))
    print("logos:", sum(1 for v in out.values() if v["logo"]), "sin color:", sum(1 for v in out.values() if v["c"] == 0))

main()
