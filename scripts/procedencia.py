#!/usr/bin/env python3
"""La procedencia de una mente: ¿cuántos recuerdos dicen de dónde vienen y quién los escribió?

La v1 lo pide para el 100 % (`docs/V1.md`, «Procedencia»). Este guion lo cuenta en una mente de verdad sin cargar la
lente ni cambiar nada: abre `mem.db` solo para leer y mira la fuente y la confianza de cada recuerdo. Lo olvidado no cuenta (ya no tiene
texto); lo que dejó de valer sí, porque sigue en la historia. No enseña ningún texto, solo etiquetas. Cuesta 0 € y
0 fichas.

    uv run python scripts/procedencia.py <carpeta de la mente o su mem.db> [--json salida.json]

Cada recuerdo cae en una clase:

- **Tú:** lo que escribiste en Esme (`mcp` con tu confianza, `tú`, `user`) o lo que encargaste (`encargo`).
- **Una tarea:** lo que aprendió una tarea del Taller (`taller:<tarea>` o `taller:<tarea>:<ia>`).
- **Una IA con nombre:** lo que guardó por MCP una IA que se presentó (`mcp:claude-code`, desde #125).
- **Tu equipo:** `equipo` y `equipo:…`.
- **Esme:** lo que la mente saca de lo que ya tiene (`sueño`, `repeticion`, `necesidad`).
- **Importado:** de otro servicio (`chatgpt:…`, `x:…`, `rea:…`) o de una dirección web.
- **Un fichero:** una ruta.
- **Una IA sin nombre:** `mcp` con la confianza de una IA. Es lo que se guardó antes de #125, o una IA que no se
  presenta. Dice que fue una IA, no cuál.
- **Sin procedencia:** vacío o algo que no encaja en nada de lo anterior.

Las dos últimas no cumplen la meta. Si quedan, la tabla dice cuántas hay de cada etiqueta (nunca el texto).
"""
from __future__ import annotations

import argparse
import json
import re
import sqlite3
import sys
from collections import Counter
from pathlib import Path

TU = 1.0                        # daimon/immune.py, TRUST["user"]: lo que escribes tú entra con esta confianza
CLASES = ("tú", "una tarea", "una IA con nombre", "tu equipo", "Esme", "importado", "un fichero",
          "una IA sin nombre", "sin procedencia")
NO_CUMPLEN = ("una IA sin nombre", "sin procedencia")

_TAREA = re.compile(r"taller:[a-z0-9]{6,16}(:[a-z0-9][a-z0-9._-]{0,39})?")
_IA = re.compile(r"mcp:[a-z0-9][a-z0-9._-]{0,39}")
_SERVICIO = re.compile(r"[a-z][a-z0-9_-]*:\S+")
_ESME = {"sueño", "repeticion", "necesidad"}


def clase(fuente: str | None, confianza: float | None) -> str:
    """De dónde viene un recuerdo, por su fuente y su confianza (la misma lectura que la página de Memoria)."""
    f = (fuente or "").strip()
    if f in {"tú", "user", "encargo"} or (f == "mcp" and (confianza or 0) >= TU):
        return "tú"
    if f == "mcp":
        return "una IA sin nombre"
    if _TAREA.fullmatch(f):
        return "una tarea"
    if _IA.fullmatch(f):
        return "una IA con nombre"
    if f.startswith(("taller:", "mcp:")):
        return "sin procedencia"            # una etiqueta de tarea o de IA a medias no dice quién
    if f == "equipo" or f.startswith("equipo:"):
        return "tu equipo"
    if f in _ESME:
        return "Esme"
    if "/" in f or "\\" in f:
        # una dirección web viene de fuera; lo demás con barras es una ruta
        return "importado" if re.match(r"https?://", f) else "un fichero"
    if _SERVICIO.fullmatch(f):
        return "importado"
    return "sin procedencia"


def cuenta(filas) -> dict:
    """`filas`: (fuente, confianza) de cada recuerdo que no se olvidó."""
    por_clase: Counter[str] = Counter()
    sin_cumplir: Counter[str] = Counter()
    for fuente, confianza in filas:
        c = clase(fuente, confianza)
        por_clase[c] += 1
        if c in NO_CUMPLEN:
            sin_cumplir[(fuente or "").strip() or "(vacía)"] += 1
    total = sum(por_clase.values())
    cumplen = total - sum(por_clase[c] for c in NO_CUMPLEN)
    return {"recuerdos": total, "cumplen": cumplen, "porcentaje": round(100 * cumplen / total, 1) if total else None,
            "clases": {c: por_clase[c] for c in CLASES if por_clase[c]},
            "sin_cumplir": dict(sin_cumplir.most_common(10))}


def lee(ruta: Path) -> dict:
    db = ruta / "mem.db" if ruta.is_dir() else ruta
    if not db.is_file():
        raise SystemExit(f"No hay ninguna mente en {ruta} (falta mem.db).")
    con = sqlite3.connect(f"{db.resolve().as_uri()}?mode=ro", uri=True)     # solo para leer: no se toca la mente
    try:
        # deleted: 0 vale, 2 dejó de valer (historia), 1 olvidado (sin texto)
        return cuenta(con.execute("SELECT source, trust FROM events WHERE COALESCE(deleted, 0) != 1"))
    finally:
        con.close()


def tabla(r: dict) -> str:
    if not r["recuerdos"]:
        return "La mente no tiene recuerdos."
    pct = f"{r['porcentaje']:.1f}".replace(".", ",")
    titulo = f"{r['cumplen']} de {r['recuerdos']} recuerdos dicen de dónde vienen y quién los escribió: {pct} % (la v1 pide el 100 %)."
    lineas = [titulo, "", "| De dónde viene | Recuerdos |", "|---|---|"]
    lineas += [f"| {c} | {n} |" for c, n in r["clases"].items()]
    if r["sin_cumplir"]:
        lineas += ["", "Los que no lo dicen, por su etiqueta: " + ", ".join(f"«{f}» ({n})" for f, n in r["sin_cumplir"].items()) + "."]
    return "\n".join(lineas)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("mente", type=Path, help="la carpeta de la mente o su mem.db")
    ap.add_argument("--json", type=Path)
    a = ap.parse_args()
    r = lee(a.mente)
    print(tabla(r))
    if a.json:
        a.json.write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
