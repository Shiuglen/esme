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

Tres medidas más, para no fiarse de un umbral que solo acierta con las frases con las que se eligió:

- **Separa:** de un par bueno y uno malo cogidos al azar, cuántas veces el bueno se parece más (1,00 = se separan
  del todo; 0,50 = la lente no distingue). No depende de ningún umbral.
- **Con margen:** el umbral sin falsos más un margen (0,02), que es el que se puede fijar: el malo más parecido que
  se ha visto no es el más parecido que existe.
- **Fuera de muestra:** el umbral se pone sin mirar una casilla (con las demás, más el margen) y se prueba en ella;
  así con todas. Es lo que le pasará a una casilla que el banco no tiene.

Con `--prefijos` compara además qué instrucción delante del texto separa mejor. EmbeddingGemma codifica distinto
según para qué es el texto: la mente guarda los recuerdos con la de documento («title: none | text: »), pensada para
que una pregunta los encuentre, y comparar dos frases entre sí es otra tarea («task: sentence similarity | query: »).

**Lo que este guion no ve.** Los pares malos del banco son fáciles: casillas distintas de un proyecto de mentira. En
una mente de verdad, dos notas del mismo asunto se parecen sin contradecirse, y cada hecho nuevo se compara con todos
los que ya valen, no con uno. Un umbral que aquí no junta ningún par malo puede llenar de avisos una mente real: eso
lo mide `scripts/avisos_reales.py`, y hay que mirarlo antes de mover un umbral
(docs/resultados/2026-11-14-umbrales-hechos.md: la instrucción que mejor separa aquí es la peor allí).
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

MARGEN = 0.02
# Con qué se comparan dos textos. `None`: con los vectores de los recuerdos (prefijo de documento y adaptador), que es
# como compara la mente. Un texto: esa instrucción delante, como la pide EmbeddingGemma (su ficha).
PREFIJOS: dict[str, str | None] = {
    "como los recuerdos": None,
    "ninguno": "",
    "parecido": "task: sentence similarity | query: ",
    "agrupar": "task: clustering | query: ",
    "clasificar": "task: classification | query: ",
    "comprobar": "task: fact checking | query: ",
}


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


def separa(buenos: list[float], malos: list[float]) -> float:
    """De un par bueno y uno malo al azar, cuántas veces el bueno se parece más (un empate vale medio)."""
    b, m = np.asarray(buenos, dtype=float)[:, None], np.asarray(malos, dtype=float)[None, :]
    return float(((b > m).sum() + 0.5 * (b == m).sum()) / (b.size * m.size))


def fuera_de_muestra(buenos: list[float], malos: list[float], de_buenos: list[str],
                     de_malos: list[tuple[str, str]], margen: float = MARGEN) -> dict:
    """El umbral se pone sin mirar una casilla (el par malo más parecido de las demás, más el margen) y se prueba
    en ella: ¿junta sus pares buenos?, ¿junta algún par malo en el que ella está? Así con cada casilla."""
    b, m = np.asarray(buenos, dtype=float), np.asarray(malos, dtype=float)
    jb = tb = jm = tm = 0
    usados: list[float] = []
    for c in sorted(set(de_buenos) | {x for par in de_malos for x in par}):
        suyos_m = np.array([c in par for par in de_malos], dtype=bool)
        suyos_b = np.array([x == c for x in de_buenos], dtype=bool)
        if not (~suyos_m).any():
            continue
        t = float(m[~suyos_m].max()) + margen
        usados.append(t)
        jb, tb = jb + int((b[suyos_b] >= t).sum()), tb + int(suyos_b.sum())
        jm, tm = jm + int((m[suyos_m] >= t).sum()), tm + int(suyos_m.sum())
    return {"buenos_juntos": round(jb / tb, 3) if tb else None, "malos_juntos": round(jm / tm, 3) if tm else None,
            "umbral_min": round(min(usados), 4) if usados else None, "umbral_max": round(max(usados), 4) if usados else None}


def umbrales(buenos: list[float], malos: list[float], hoy: float, margen: float = MARGEN) -> dict:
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
            "hoy": con(hoy), "sin_falsos": con(sin_falsos), "equilibrado": con(equilibrado),
            "separa": round(separa(buenos, malos), 4), "con_margen": con(sin_falsos + margen)}


def _vectores(home: Home, textos: list[str], prefijo: str | None = None) -> np.ndarray:
    """Los vectores con los que se comparan dos textos, según `PREFIJOS`."""
    if prefijo is None:
        return home.hippo.lens.encode(textos)
    return home.hippo.lens.compara(textos, prefijo)


def _parecidos(home: Home, pares: list[tuple[str, str]], prefijo: str | None = None) -> list[float]:
    textos = sorted({t for p in pares for t in p})
    v = _vectores(home, textos, prefijo)
    i = {t: k for k, t in enumerate(textos)}
    return [float(v[i[x]] @ v[i[y]]) for x, y in pares]


def casilla_de(b) -> dict[str, str]:
    """De cada nombre (ya normalizado) y de cada frase, a qué casilla pertenece."""
    out: dict[str, str] = {}
    for g in _grupos(b):
        for c, (f, vs) in g.items():
            out.update({n: c for n in nombres(b, c)})
            out.update({f.format(v=v): c for v in vs})
    return out


def _decision(home: Home, b, buenos, malos, hoy: float, prefijo: str | None) -> dict:
    de = casilla_de(b)
    sb, sm = _parecidos(home, buenos, prefijo), _parecidos(home, malos, prefijo)
    return {**umbrales(sb, sm, hoy),
            "fuera_de_muestra": fuera_de_muestra(sb, sm, [de[x] for x, _ in buenos], [(de[x], de[y]) for x, y in malos])}


def _mide(home: Home, b, prefijo: str | None) -> dict:
    bt, mt = pares_de_temas(b)
    bf, mf = pares_de_frases(b)
    return {"misma_casilla": _decision(home, b, bt, mt, home.hechos.sim_tema, prefijo),
            "choque": _decision(home, b, bf, mf, home.hechos.sim_choque, prefijo)}


def calibra(lente: str = "hash", config: str = "init", prefijos: bool = False) -> dict:
    """Con `prefijos`, además de como codifica hoy la mente, mide cada instrucción de `PREFIJOS` (`por_prefijo`)."""
    b = _banco()
    encoder = None
    if lente == "hash":
        from tests.fakes import fake_encoder
        encoder = fake_encoder(256)
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "mente").mkdir()
        (Path(d) / "mente" / "config.json").write_text(json.dumps(b.config_de(config)), encoding="utf-8")
        home = Home(Path(d) / "mente", encoder=encoder)
        out = {"lente": lente, "config": config, **_mide(home, b, None)}
        if prefijos:
            out["por_prefijo"] = {n: {"prefijo": p, **(_mide(home, b, p) if p is not None else
                                                      {k: out[k] for k in ("misma_casilla", "choque")})}
                                  for n, p in PREFIJOS.items()}
        home.hippo.db.close()
    return out


_DECISIONES = (("Misma casilla", "misma_casilla"), ("Choque", "choque"))


def _corte(c: dict) -> str:
    return f"{c['umbral']:.3f} ({c['buenos_juntos']:.0%} · {c['malos_juntos']:.0%})"


def _fuera(x: dict) -> str:
    f = x["fuera_de_muestra"]
    return "sin datos" if f["buenos_juntos"] is None else f"{f['buenos_juntos']:.0%} · {f['malos_juntos']:.1%}"


def tabla(r: dict) -> str:
    cabecera = ("| Decisión | Pares buenos / malos | Parecido buenos (mín · mediana · máx) | Parecido malos (mín · mediana · máx) | "
                "Hoy: buenos juntos · malos juntos | Sin falsos | Equilibrado | Separa | Con margen | Fuera de muestra |")
    lineas = [f"Lente {r['lente']} · mente de {r['config']}", "", cabecera, "|---|---|---|---|---|---|---|---|---|---|"]
    for nombre, clave in _DECISIONES:
        x = r[clave]
        pb, pm = x["parecido_buenos"], x["parecido_malos"]
        lineas.append(f"| {nombre} | {x['buenos']} / {x['malos']} | {pb['min']:.3f} · {pb['mediana']:.3f} · {pb['max']:.3f} | "
                      f"{pm['min']:.3f} · {pm['mediana']:.3f} · {pm['max']:.3f} | {_corte(x['hoy'])} | {_corte(x['sin_falsos'])} | "
                      f"{_corte(x['equilibrado'])} | {x['separa']:.3f} | {_corte(x['con_margen'])} | {_fuera(x)} |")
    if r.get("por_prefijo"):
        lineas += ["", "Qué instrucción delante del texto separa mejor (misma lente):", "",
                   "| Instrucción | Decisión | Separa | Sin falsos | Con margen | Fuera de muestra |", "|---|---|---|---|---|---|"]
        for n, x in r["por_prefijo"].items():
            for nombre, clave in _DECISIONES:
                d = x[clave]
                lineas.append(f"| {n} | {nombre} | {d['separa']:.3f} | {_corte(d['sin_falsos'])} | {_corte(d['con_margen'])} | {_fuera(d)} |")
    return "\n".join(lineas)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--lente", choices=["hash", "real"], default="real")
    ap.add_argument("--config", choices=["init", "app"], default="init")
    ap.add_argument("--prefijos", action="store_true", help="compara qué instrucción delante del texto separa mejor")
    ap.add_argument("--json", type=Path)
    a = ap.parse_args()
    r = calibra(a.lente, a.config, a.prefijos)
    print(tabla(r))
    if a.json:
        a.json.write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
