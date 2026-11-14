#!/usr/bin/env python3
"""¿Cuántos avisos de choque sobrarían en una mente de verdad? El fondo real frente a los choques del banco.

El banco de los hechos dice cuántas contradicciones caza un umbral, pero sus pares que no chocan son fáciles: casillas
distintas de un proyecto de mentira. En una mente de verdad, dos notas del mismo asunto se parecen sin contradecirse.
Este guion mide ese fondo: de los recuerdos que escribió la persona, el parecido de cada uno con el más parecido de los
demás, que es lo que `hechos.py` mira al apuntar un hecho nuevo. Casi ninguno contradice a otro, así que la parte que
pasa de un umbral es, con poco error, la de avisos que sobrarían. Es una cota alta: aquí se comparan todas las notas
entre sí, y la mente solo compara hechos del mismo ámbito.

Y lo cruza con las contradicciones del banco: para cada tope de avisos de sobra (1, 2, 5, 10 y 20 de cada 100 notas),
qué umbral lo cumple y cuántas contradicciones del banco cazaría. Con cada forma de comparar: como los recuerdos (los
vectores que la mente ya tiene) y con las instrucciones de la lente (`scripts/calibra_hechos.py --prefijos`).

Las notas casi repetidas (un vecino a 0,97 o más) se cuentan aparte: decir dos veces lo mismo no es un aviso de sobra.

Abre la mente solo para leer y no enseña ni guarda ningún texto: solo parecidos.

    uv run python scripts/avisos_reales.py <carpeta de la mente> [--clase tú] [--tope 400] [--todas] [--json salida.json]
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import math
import random
import sqlite3
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daimon.lens import Lens  # noqa: E402

CASI_REPETIDO = 0.97
TOPES = (0.01, 0.02, 0.05, 0.10, 0.20)
REJILLA = tuple(round(0.50 + 0.02 * i, 2) for i in range(24))        # 0,50 … 0,96
DE_SERIE = ("como los recuerdos", "parecido", "comprobar")


def _guion(nombre: str):
    if nombre in sys.modules:
        return sys.modules[nombre]
    spec = importlib.util.spec_from_file_location(nombre, ROOT / "scripts" / f"{nombre}.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


# ── las cuentas ───────────────────────────────────────────────────────────────────────────────
def fondo(V: np.ndarray, casi: float = CASI_REPETIDO) -> dict:
    """De cada nota, el parecido con la más parecida de las demás. Las casi repetidas van aparte."""
    V = np.asarray(V, dtype=np.float32)
    if len(V) < 2:
        return {"n": len(V), "casi_repetidas": 0.0, "vecino": []}
    S = V @ V.T
    np.fill_diagonal(S, -np.inf)
    nn = S.max(axis=1)
    return {"n": len(V), "casi_repetidas": round(float((nn >= casi).mean()), 4),
            "vecino": sorted(float(x) for x in nn[nn < casi])}


def cruce(vecino: list[float], choques: list[float], topes=TOPES, rejilla=REJILLA) -> dict:
    """Con «≥ umbral», como hechos.py. `por_tope`: el umbral más bajo que deja como mucho esa parte de las notas con
    aviso, y cuántos choques del banco caza. `por_umbral`: lo mismo leído al revés, para cada umbral de la rejilla."""
    v, c = np.asarray(vecino, dtype=float), np.asarray(choques, dtype=float)
    desc = np.sort(v)[::-1]
    caza = lambda t: round(float((c >= t).mean()), 4) if c.size else None
    sobran = lambda t: round(float((v >= t).mean()), 4) if v.size else None
    por_tope = {}
    for b in topes:
        k = int(np.floor(b * v.size + 1e-9))               # cuántas notas pueden llevar aviso
        # justo por encima de la primera nota que ya no puede llevar aviso, a cuatro cifras: el que se lee es el que se aplicó
        t = round((math.floor(float(desc[k]) * 1e4) + 1) / 1e4, 4) if k < v.size else (round(float(desc[-1]), 4) if v.size else 1.0)
        por_tope[f"{b:.2f}"] = {"umbral": t, "sobran": sobran(t), "caza": caza(t)}
    return {"por_tope": por_tope, "por_umbral": {f"{t:.2f}": {"sobran": sobran(t), "caza": caza(t)} for t in rejilla}}


def _cuantil(xs: list[float], q: float) -> float | None:
    return round(float(np.quantile(np.asarray(xs, dtype=float), q)), 4) if xs else None


# ── la mente, solo para leer ───────────────────────────────────────────────────────────────────
def notas(ruta: Path, clase: str = "tú", tope: int = 400, semilla: int = 7) -> tuple[list[str], np.ndarray, int]:
    """(textos, sus vectores guardados, cuántas había) de los recuerdos vivos de esa clase de procedencia. Los textos
    no salen de aquí: solo se codifican. Con más de `tope`, una muestra (siempre la misma)."""
    proc = _guion("procedencia")
    db = ruta / "mem.db" if ruta.is_dir() else ruta
    if not db.is_file():
        raise SystemExit(f"No hay ninguna mente en {ruta} (falta mem.db).")
    con = sqlite3.connect(f"{db.resolve().as_uri()}?mode=ro", uri=True)       # solo para leer: no se toca la mente
    try:
        filas = con.execute("SELECT row, text, source, trust FROM events WHERE COALESCE(deleted, 0) = 0 ORDER BY row").fetchall()
    finally:
        con.close()
    vistos: set[str] = set()
    suyas = []
    for row, texto, fuente, confianza in filas:
        t = " ".join(str(texto or "").split())
        if t and t not in vistos and proc.clase(fuente, confianza) == clase:
            vistos.add(t)
            suyas.append((row, t))
    habia = len(suyas)
    if not suyas:
        return [], np.zeros((0, 0), dtype=np.float32), 0
    if tope and habia > tope:
        suyas = sorted(random.Random(semilla).sample(suyas, tope))
    V = np.load(db.with_suffix(".vectors.npy"), mmap_mode="r")
    return [t for _, t in suyas], np.asarray(V[[r for r, _ in suyas]], dtype=np.float32), habia


def lente_de(ruta: Path, encoder=None) -> Lens:
    """La lente de esa mente (su codificador, sus prefijos y su adaptador), sin abrir la mente."""
    carpeta = ruta if ruta.is_dir() else ruta.parent
    cfg_file = carpeta / "config.json"
    cfg = json.loads(cfg_file.read_text(encoding="utf-8")) if cfg_file.exists() else {}
    if encoder is None:
        from daimon.home import encoder_from_config
        encoder = encoder_from_config(cfg)
    enc, dim = encoder
    if (carpeta / "lens.npz").exists():
        lens = Lens.load(carpeta / "lens.npz", enc)
        lens.query_prefix, lens.doc_prefix = cfg.get("query_prefix", lens.query_prefix), cfg.get("doc_prefix", lens.doc_prefix)
        return lens
    return Lens(enc, dim, query_prefix=cfg.get("query_prefix", ""), doc_prefix=cfg.get("doc_prefix", ""))


def mide(ruta: Path, clase: str = "tú", tope: int = 400, semilla: int = 7, encoder=None,
         formas: tuple[str, ...] = DE_SERIE) -> dict:
    cal, banco = _guion("calibra_hechos"), _guion("banco_hechos")
    textos, guardados, habia = notas(ruta, clase, tope, semilla)
    if len(textos) < 2:
        return {"clase": clase, "notas": len(textos), "habia": habia, "casi_repetido": CASI_REPETIDO, "formas": {}}
    lens = lente_de(ruta, encoder)
    chocan, no_chocan = cal.pares_de_frases(banco)
    frases = sorted({t for p in chocan + no_chocan for t in p})
    out = {"clase": clase, "notas": len(textos), "habia": habia, "casi_repetido": CASI_REPETIDO,
           "pares_que_chocan": len(chocan), "formas": {}}
    for forma in formas:
        instruccion = None if forma == "como los recuerdos" else cal.PREFIJOS[forma]
        if instruccion is None:
            V, F = guardados, lens.encode(frases)                     # las notas, tal como las guardó la mente
        else:
            V, F = lens.compara(textos, instruccion), lens.compara(frases, instruccion)
        i = {t: k for k, t in enumerate(frases)}
        de_pares = [[float(F[i[x]] @ F[i[y]]) for x, y in ps] for ps in (chocan, no_chocan)]
        f = fondo(V)
        malos = de_pares[1]
        out["formas"][forma] = {
            "instruccion": instruccion, "casi_repetidas": f["casi_repetidas"], "con_vecino": len(f["vecino"]),
            "vecino": {q: _cuantil(f["vecino"], x) for q, x in (("p50", 0.5), ("p75", 0.75), ("p90", 0.9), ("p95", 0.95), ("p99", 0.99))},
            "banco_sin_falsos": round(float(max(malos)), 4) if malos else None,
            **cruce(f["vecino"], de_pares[0])}
    return out


def tabla(r: dict) -> str:
    if r["notas"] < 2:
        return f"La mente no tiene bastantes recuerdos de «{r['clase']}» para comparar."
    pct = lambda x: "—" if x is None else f"{100 * x:.0f} %"
    muestra = "" if r["notas"] == r["habia"] else f" (muestra de {r['habia']})"
    titulo = (f"{r['notas']} recuerdos de «{r['clase']}»{muestra}, cada uno contra el más parecido de los demás · "
              f"{r['pares_que_chocan']} pares del banco que se contradicen")
    cabecera = ("| Cómo se compara | Vecino más parecido (p50 · p90 · p99) | Casi repetidas | "
                + " | ".join(f"Tope {100 * b:.0f} %" for b in TOPES) + " |")
    lineas = [titulo, "", cabecera, "|---|---|---|" + "---|" * len(TOPES)]
    for forma, x in r["formas"].items():
        v = x["vecino"]
        celdas = [f"{c['umbral']:.3f} (caza {pct(c['caza'])})" for c in x["por_tope"].values()]
        lineas.append(f"| {forma} | {v['p50']:.3f} · {v['p90']:.3f} · {v['p99']:.3f} | {pct(x['casi_repetidas'])} | " + " | ".join(celdas) + " |")
    leyenda = ("Cada tope: el umbral que deja como mucho esa parte de las notas con un aviso de sobra, y qué parte de las "
               "contradicciones del banco caza.")
    lineas += ["", leyenda, "", "Por umbral (avisos de sobra · contradicciones cazadas):", "",
               "| Umbral | " + " | ".join(r["formas"]) + " |", "|---|" + "---|" * len(r["formas"])]
    for t in REJILLA:
        k = f"{t:.2f}"
        lineas.append(f"| {k} | " + " | ".join(f"{pct(x['por_umbral'][k]['sobran'])} · {pct(x['por_umbral'][k]['caza'])}"
                                                for x in r["formas"].values()) + " |")
    return "\n".join(lineas)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("mente", type=Path, help="la carpeta de la mente o su mem.db")
    ap.add_argument("--clase", default="tú", help="de quién son los recuerdos que se miran (como en scripts/procedencia.py)")
    ap.add_argument("--tope", type=int, default=400, help="como mucho cuántos recuerdos (una muestra, siempre la misma)")
    ap.add_argument("--todas", action="store_true", help="con todas las instrucciones de la lente, no solo las mejores")
    ap.add_argument("--json", type=Path)
    a = ap.parse_args()
    formas = DE_SERIE
    if a.todas:
        cal = _guion("calibra_hechos")
        formas = ("como los recuerdos", *[n for n, p in cal.PREFIJOS.items() if isinstance(p, str)])
    r = mide(a.mente, a.clase, a.tope, formas=formas)
    print(tabla(r))
    if a.json:
        a.json.write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
