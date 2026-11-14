#!/usr/bin/env python3
"""Ensayo: ¿el cerebro de este código abre una mente de antes sin perder nada? Sobre una copia, nunca sobre la mente.

Antes de instalar una versión nueva encima de una mente con recuerdos conviene saberlo. El guion:

1. Toma la huella (sha256) de cada fichero de la mente, abriéndola solo para leer.
2. Copia la carpeta a un sitio temporal y abre la COPIA con el cerebro de este código, que le añade sus tablas nuevas.
3. Comprueba en la copia:
   - que siguen los mismos recuerdos (vivos, de la historia y olvidados) y que cada uno tiene su vector;
   - que la lente de hoy codifica en el mismo espacio que los vectores guardados: una muestra vuelta a codificar se
     parece a lo que había, y buscando con el principio de un recuerdo sale ese recuerdo;
   - que se compone un contexto;
   - que se apunta un hecho de prueba, se sustituye por otro y, al olvidar los dos, la mente queda con los recuerdos
     de antes;
   - que se cierra y se vuelve a abrir.
4. Comprueba que la mente original no cambió (mismas huellas) y borra la copia.

No enseña ni guarda ningún texto de la mente: solo recuentos, parecidos y tiempos.

    uv run python scripts/ensayo_mente.py <carpeta de la mente> [--muestra 40] [--json salida.json]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import shutil
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daimon.gate import recuerda  # noqa: E402
from daimon.hechos import clave_tema  # noqa: E402
from daimon.home import ENCODER_POR_DEFECTO, Home  # noqa: E402

MISMO_ESPACIO = 0.95        # una frase vuelta a codificar con la misma lente da casi el mismo vector
PRUEBA = ("Ensayo de Esme: el color de la prueba {n} es {v}", "color de la prueba de ensayo")


def huellas(carpeta: Path) -> dict[str, str]:
    out = {}
    for p in sorted(carpeta.rglob("*")):
        if p.is_file():
            h = hashlib.sha256()
            with p.open("rb") as f:
                for trozo in iter(lambda: f.read(1 << 20), b""):
                    h.update(trozo)
            out[str(p.relative_to(carpeta))] = h.hexdigest()
    return out


def _solo_leer(db: Path) -> sqlite3.Connection:
    return sqlite3.connect(f"{db.resolve().as_uri()}?mode=ro", uri=True)


def recuento(db: Path) -> dict:
    con = _solo_leer(db)
    try:
        por = dict(con.execute("SELECT COALESCE(deleted, 0), COUNT(*) FROM events GROUP BY 1"))
        tablas = sorted(r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'"))
    finally:
        con.close()
    return {"vivos": por.get(0, 0), "historia": por.get(2, 0), "olvidados": por.get(1, 0), "tablas": tablas}


def _cuantiles(xs: list[float]) -> dict | None:
    if not xs:
        return None
    a = np.asarray(xs, dtype=float)
    return {"min": round(float(a.min()), 4), "p5": round(float(np.quantile(a, 0.05)), 4), "p50": round(float(np.median(a)), 4)}


def ensaya(mente: Path, muestra: int = 40, semilla: int = 7, encoder=None) -> dict:
    mente = mente.expanduser().resolve()
    if not (mente / "mem.db").is_file():
        raise SystemExit(f"No hay ninguna mente en {mente} (falta mem.db).")
    antes_huellas = huellas(mente)
    antes = recuento(mente / "mem.db")
    out: dict = {"ficheros": len(antes_huellas), "bytes": sum(p.stat().st_size for p in mente.rglob("*") if p.is_file()),
                 "antes": {k: antes[k] for k in ("vivos", "historia", "olvidados")}, "pasos": {}}
    paso = out["pasos"]
    with tempfile.TemporaryDirectory(prefix="ensayo-mente-") as d:
        copia = Path(d) / "mente"
        shutil.copytree(mente, copia)
        t0 = time.perf_counter()
        home = Home(copia, encoder=encoder)
        out["abre_s"] = round(time.perf_counter() - t0, 2)
        out["lente"] = "(puesta desde fuera)" if encoder else str(home.config.get("encoder", ENCODER_POR_DEFECTO))
        home.hippo.db.commit()
        ahora = recuento(copia / "mem.db")
        out["tablas_nuevas"] = sorted(set(ahora["tablas"]) - set(antes["tablas"]))
        paso["los mismos recuerdos"] = all(ahora[k] == antes[k] for k in ("vivos", "historia", "olvidados"))
        filas = home.hippo.db.execute("SELECT COUNT(*) FROM events").fetchone()[0]
        paso["un vector por recuerdo"] = len(home.hippo.V) == filas and len(home.hippo) == antes["vivos"]

        # la lente de hoy frente a los vectores guardados
        vivos = home.hippo.db.execute("SELECT row, id, text FROM events WHERE deleted=0 AND length(text) > 40 ORDER BY row").fetchall()
        elegidos = random.Random(semilla).sample(vivos, min(muestra, len(vivos)))
        t0 = time.perf_counter()
        nuevos = home.hippo.lens.encode([t for _r, _i, t in elegidos]) if elegidos else np.zeros((0, home.hippo.lens.dim))
        out["codifica_ms"] = round(1000 * (time.perf_counter() - t0) / max(len(elegidos), 1), 1)
        parecidos = [float(nuevos[k] @ home.hippo.V[r]) for k, (r, _i, _t) in enumerate(elegidos)]
        out["vuelto_a_codificar"] = _cuantiles(parecidos)
        paso["la lente es la misma"] = bool(parecidos) and float(np.median(parecidos)) >= MISMO_ESPACIO
        # buscando con el principio de un recuerdo, ¿sale ese recuerdo?
        primero = arriba = 0
        for _r, eid, texto in elegidos[:20]:
            ids = [h.event.id for h in home.hippo.recall(" ".join(texto.split())[:160], k=5, hops=0)]
            primero += ids[:1] == [eid]
            arriba += eid in ids
        n = len(elegidos[:20])
        out["se_encuentra"] = {"preguntas": n, "el_primero": primero, "entre_cinco": arriba}
        paso["buscando sale lo guardado"] = n > 0 and arriba >= 0.8 * n

        t0 = time.perf_counter()
        _texto, usadas, dentro = home.thalamus.compose("¿Qué sé de este proyecto y de cómo se trabaja en él?", 720)
        out["compone"] = {"fichas": int(usadas), "recuerdos": len(dentro), "ms": round(1000 * (time.perf_counter() - t0))}
        paso["compone un contexto"] = antes["vivos"] == 0 or len(dentro) > 0

        # un hecho de prueba: nuevo, sustituido y olvidado
        marca = f"{semilla}-{int(time.time())}"
        a = recuerda(home, PRUEBA[0].format(n=marca, v="azul"), "hecho", "ensayo", tema=PRUEBA[1], mirar_disco=False)
        b = recuerda(home, PRUEBA[0].format(n=marca, v="verde"), "hecho", "ensayo", tema=PRUEBA[1], mirar_disco=False)
        estados = [a.get("hecho", {}).get("estado"), b.get("hecho", {}).get("estado")]
        out["hecho_de_prueba"] = estados
        paso["apunta y sustituye un hecho"] = estados == ["nuevo", "sustituye"]
        home.olvida(b["id"])
        home.olvida(a["id"])
        home.hippo.db.commit()
        tras = recuento(copia / "mem.db")
        sin_rastro = not (home.hippo.db.execute("SELECT 1 FROM hechos WHERE fuente='ensayo'").fetchone()
                          or home.hippo.db.execute("SELECT 1 FROM temas WHERE clave=?", (clave_tema(PRUEBA[1]),)).fetchone())
        paso["olvidar lo deja como estaba"] = (tras["vivos"], tras["historia"]) == (antes["vivos"], antes["historia"]) and sin_rastro
        home.hippo.db.close()

        t0 = time.perf_counter()
        otra = Home(copia, encoder=encoder)
        paso["se vuelve a abrir"] = len(otra.hippo) == antes["vivos"]
        out["reabre_s"] = round(time.perf_counter() - t0, 2)
        otra.hippo.db.close()
    paso["la mente original no cambió"] = huellas(mente) == antes_huellas
    out["bien"] = all(paso.values())
    return out


def tabla(r: dict) -> str:
    a = r["antes"]
    titulo = (f"Mente de {a['vivos']} recuerdos vivos, {a['historia']} en la historia y {a['olvidados']} olvidados "
              f"({r['ficheros']} ficheros, {r['bytes'] / 1e6:.1f} MB). Ensayo sobre una copia.")
    lineas = [titulo, "",
              f"- Lente: {r['lente']} · abre en {r['abre_s']} s (reabre en {r['reabre_s']} s) · codifica en {r['codifica_ms']} ms por recuerdo",
              f"- Tablas que añade el cerebro de hoy: {', '.join(r['tablas_nuevas']) or 'ninguna'}"]
    v = r["vuelto_a_codificar"]
    if v:
        lineas.append(f"- Vuelto a codificar frente a lo guardado: mediana {v['p50']:.3f}, el 5 % más bajo {v['p5']:.3f}, mínimo {v['min']:.3f}")
    s = r["se_encuentra"]
    lineas += [f"- Buscando con el principio de {s['preguntas']} recuerdos: sale el primero en {s['el_primero']} y entre los cinco primeros en {s['entre_cinco']}",
               f"- Contexto de 720 fichas: {r['compone']['recuerdos']} recuerdos, {r['compone']['fichas']} fichas, {r['compone']['ms']} ms",
               f"- Hecho de prueba: {' → '.join(str(e) for e in r['hecho_de_prueba'])}", ""]
    lineas += [f"- {'Sí' if ok else 'NO'}: {nombre}" for nombre, ok in r["pasos"].items()]
    lineas += ["", "El cerebro de hoy abre esta mente sin perder nada." if r["bien"] else "NO está lista: mira los pasos que fallan."]
    return "\n".join(lineas)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("mente", type=Path, help="la carpeta de la mente")
    ap.add_argument("--muestra", type=int, default=40, help="cuántos recuerdos se vuelven a codificar")
    ap.add_argument("--json", type=Path)
    a = ap.parse_args()
    r = ensaya(a.mente, a.muestra)
    print(tabla(r))
    if a.json:
        a.json.write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0 if r["bien"] else 1


if __name__ == "__main__":
    sys.exit(main())
