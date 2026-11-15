#!/usr/bin/env python3
"""Deja en src/datos/hoy.json lo que la portada y las colecciones enseñan sin pedir fragmentos:
las últimas llegadas con su fecha (de catalogo.db, solo lectura), las filas de cada colección
(las 24 primeras de indice.json) y los plugins cuyo autor es Anthropic.
Y en src/datos/tintes-catalogo.json, el color de cada icono de destacados.json (como tintes.py).
Todo texto es dato de las fuentes; aquí no se inventa ni se resume nada."""
import json, os, sqlite3, sys

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
from tintes import analiza  # noqa: E402

RAIZ = os.path.join(AQUI, "..")
CAT = os.path.join(RAIZ, "salida", "catalogo")
DB = os.path.join(RAIZ, "..", "catalogo", "catalogo.db")

indice = json.load(open(os.path.join(CAT, "indice.json")))
filas = {}
for frag in indice["fragmentos"]:
    if frag["tipo"] == "modelo":
        continue
    for fila in json.load(open(os.path.join(CAT, frag["fichero"]))):
        filas[fila[0]] = fila

colecciones = []
for c in indice["colecciones"]:
    colecciones.append({
        "clave": c["clave"], "titulo": c["titulo"], "total": c["total"],
        "filas": [filas[i] for i in c["ids"] if i in filas],
    })

db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
recientes = []
for (cid, fecha) in db.execute(
    "select id, fecha from cosa where tipo='servidor' and fecha is not null and fecha!='' order by fecha desc limit 12"
):
    if cid in filas:
        recientes.append({"fila": filas[cid], "fecha": fecha[:16]})
dias = [list(r) for r in db.execute(
    "select substr(fecha,1,10) d, count(*) from cosa where tipo='servidor' and fecha!='' group by d order by d desc limit 7"
)]
anthropic = [r[0] for r in db.execute(
    "select id from cosa where tipo='paquete' and autor='Anthropic' order by nombre"
) if r[0] in filas]

hoy = {"generado": indice["generado"], "total": indice["total"], "por_tipo": indice["por_tipo"],
       "recientes": recientes, "dias": dias, "anthropic": anthropic, "colecciones": colecciones}
json.dump(hoy, open(os.path.join(RAIZ, "src", "datos", "hoy.json"), "w"), ensure_ascii=False, separators=(",", ":"))

tintes = {}
for fila in json.load(open(os.path.join(RAIZ, "src", "datos", "destacados.json"))):
    if fila[9]:
        try:
            t = analiza(fila[9])
        except Exception:
            t = None
        if t:
            tintes[fila[0]] = t
json.dump(tintes, open(os.path.join(RAIZ, "src", "datos", "tintes-catalogo.json"), "w"), separators=(",", ":"))
print("recientes", len(recientes), "dias", dias[:3], "anthropic", len(anthropic),
      "colecciones", [(c["clave"], len(c["filas"])) for c in colecciones][:4], "tintes", len(tintes))
print(list(tintes.items())[:3])
