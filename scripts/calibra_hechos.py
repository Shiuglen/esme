#!/usr/bin/env python3
"""Calibra los dos umbrales de los hechos con la lente de verdad: ¿desde qué parecido son la misma casilla o chocan?

`daimon/hechos.py` decide dos cosas por parecido, sin llamar a ningún modelo:

- **Misma casilla** (`sim_tema`, 0,86): «gestor de paquetes» y «package manager» son el mismo asunto.
- **Choque** (`sim_choque`, 0,82): «Aquí el gestor de paquetes es npm» y «… es pnpm» se contradicen.

Los dos se pusieron con el codificador de las pruebas (bolsa de palabras). Con la lente real, el banco de los hechos
bajó de 91 % a 52 % de contextos limpios cuando la IA nombra la casilla a su manera y hace caso del aviso: el aviso
casi no salta. Este guion mide, con las frases y los nombres del mismo banco, el parecido de los pares que deberían
juntarse y de los que no, y dice qué umbral los separa.

    uv run python scripts/calibra_hechos.py --lente real [--config init|app] [--json salida.json]

Solo se comparan pares que `hechos.py` llegaría a comparar: los del mismo ámbito (las casillas de un proyecto entre
sí, las tuyas entre sí). Para cada decisión da cuántos pares buenos y malos hay, sus parecidos (mínimo, mediana,
máximo), qué pasa con el umbral de hoy, el umbral más bajo que no junta ningún par malo («sin falsos») y el que mejor
separa los dos grupos («equilibrado»: la media de aciertos en buenos y en malos, en el centro del hueco que deja).
El umbral elegido se prueba de punta a punta con `scripts/banco_hechos.py --sim-tema … --sim-choque …`.
"""
from __future__ import annotations

import argparse
import importlib.util
import itertools
import json
import sys
import tempfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daimon.hechos import clave_tema  # noqa: E402
from daimon.home import Home  # noqa: E402


def _banco():
    spec = importlib.util.spec_from_file_location("banco_hechos", ROOT / "scripts" / "banco_hechos.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


def _grupos(b) -> list[dict]:
    """Las casillas que conviven en un ámbito: las de un proyecto, y las tuyas."""
    return [b.CASILLAS, b.TUYAS]


def nombres(b, casilla: str) -> list[str]:
    """Las formas distintas en que el banco dice una casilla, como las compara hechos.py: ya normalizadas
    (`clave_tema`: «GESTOR DE PAQUETES» y «Gestor de paquetes» son la misma clave y ni se miran por parecido)."""
    return list(dict.fromkeys(clave_tema(n) for n in [casilla, *b.variantes(casilla), b.OTRO_NOMBRE[casilla]]))


def pares_de_temas(b) -> tuple[list[tuple[str, str]], list[tuple[str, str]]]:
    """Buenos: dos nombres de la misma casilla. Malos: dos casillas distintas del mismo ámbito, con cualquier nombre."""
    buenos = [p for g in _grupos(b) for c in g for p in itertools.combinations(nombres(b, c), 2)]
    malos = [(x, y) for g in _grupos(b) for c1, c2 in itertools.combinations(g, 2)
             for x in nombres(b, c1) for y in nombres(b, c2)]
    return buenos, malos


def pares_de_frases(b) -> tuple[list[tuple[str, str]], list[tuple[str, str]]]:
    """Buenos: la misma casilla con otro valor (se contradicen). Malos: casillas distintas del mismo ámbito."""
    frases = {c: [f.format(v=v) for v in vs] for g in _grupos(b) for c, (f, vs) in g.items()}
    buenos = [p for c in frases for p in itertools.combinations(frases[c], 2)]
    malos = [(x, y) for g in _grupos(b) for c1, c2 in itertools.combinations(g, 2)
             for x in frases[c1] for y in frases[c2]]
    return buenos, malos


def umbrales(buenos: list[float], malos: list[float], hoy: float) -> dict:
    """Lo que separa los parecidos de los pares buenos de los de los malos (todo con «≥ umbral», como hechos.py)."""
    b, m = np.asarray(buenos, dtype=float), np.asarray(malos, dtype=float)

    def con(t: float) -> dict:
        return {"umbral": round(float(t), 4), "buenos_juntos": round(float((b >= t).mean()), 3),
                "malos_juntos": round(float((m >= t).mean()), 3)}

    sin_falsos = float(np.nextafter(m.max(), np.inf)) if m.size else float(b.min())
    # Con «≥ t», todo t en (anterior, candidato] reparte igual: se cuenta en enteros (sin empates falsos de coma
    # flotante) y, entre los mejores, se queda el hueco más ancho y su centro, el que deja más margen a los dos lados.
    candidatos = np.unique(np.concatenate([b, m]))
    nota = [int((b >= t).sum()) * len(m) + int((m < t).sum()) * len(b) for t in candidatos]
    hueco = [t - (candidatos[i - 1] if i else t) for i, t in enumerate(candidatos)]
    i = max(range(len(candidatos)), key=lambda k: (nota[k], hueco[k], candidatos[k]))
    equilibrado = (candidatos[i - 1] + candidatos[i]) / 2 if i else candidatos[i]
    q = lambda x: {"min": round(float(x.min()), 4), "mediana": round(float(np.median(x)), 4), "max": round(float(x.max()), 4)}
    return {"buenos": len(b), "malos": len(m), "parecido_buenos": q(b), "parecido_malos": q(m),
            "hoy": con(hoy), "sin_falsos": con(sin_falsos), "equilibrado": con(equilibrado)}


def _parecidos(home: Home, pares: list[tuple[str, str]]) -> list[float]:
    textos = sorted({t for p in pares for t in p})
    v = home.hippo.lens.encode(textos)              # como hechos.py: los temas y las frases se codifican igual
    i = {t: k for k, t in enumerate(textos)}
    return [float(v[i[x]] @ v[i[y]]) for x, y in pares]


def calibra(lente: str = "hash", config: str = "init") -> dict:
    b = _banco()
    encoder = None
    if lente == "hash":
        from tests.fakes import fake_encoder
        encoder = fake_encoder(256)
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "mente").mkdir()
        (Path(d) / "mente" / "config.json").write_text(json.dumps(b.config_de(config)), encoding="utf-8")
        home = Home(Path(d) / "mente", encoder=encoder)
        bt, mt = pares_de_temas(b)
        bf, mf = pares_de_frases(b)
        out = {"lente": lente, "config": config,
               "misma_casilla": umbrales(_parecidos(home, bt), _parecidos(home, mt), home.hechos.sim_tema),
               "choque": umbrales(_parecidos(home, bf), _parecidos(home, mf), home.hechos.sim_choque)}
        home.hippo.db.close()
    return out


def tabla(r: dict) -> str:
    cabecera = ("| Decisión | Pares buenos / malos | Parecido buenos (mín · mediana · máx) | Parecido malos (mín · mediana · máx) | "
                "Hoy: buenos juntos · malos juntos | Sin falsos | Equilibrado |")
    lineas = [f"Lente {r['lente']} · mente de {r['config']}", "", cabecera, "|---|---|---|---|---|---|---|"]
    f = lambda c: f"{c['umbral']:.3f} ({c['buenos_juntos']:.0%} · {c['malos_juntos']:.0%})"
    for nombre, clave in (("Misma casilla", "misma_casilla"), ("Choque", "choque")):
        x = r[clave]
        pb, pm = x["parecido_buenos"], x["parecido_malos"]
        lineas.append(f"| {nombre} | {x['buenos']} / {x['malos']} | {pb['min']:.3f} · {pb['mediana']:.3f} · {pb['max']:.3f} | "
                      f"{pm['min']:.3f} · {pm['mediana']:.3f} · {pm['max']:.3f} | {f(x['hoy'])} | {f(x['sin_falsos'])} | "
                      f"{f(x['equilibrado'])} |")
    return "\n".join(lineas)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--lente", choices=["hash", "real"], default="real")
    ap.add_argument("--config", choices=["init", "app"], default="init")
    ap.add_argument("--json", type=Path)
    a = ap.parse_args()
    r = calibra(a.lente, a.config)
    print(tabla(r))
    if a.json:
        a.json.write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
